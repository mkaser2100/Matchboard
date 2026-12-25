import { controls, refresh, configure } from "./availability.js";
import { kickoffTime, scheduledDate } from "./schedule.js";
import {
  clock,
  screens,
  copy,
  popup,
  state,
  modal,
  esc,
  $,
  statusText,
} from "./shared.js";
import { change, undoable } from "./supabase.js";
import { prepare } from "./coaching.js";
import { build } from "./lineup.js";
const formats = [5, 7, 9, 11];

// Use creation order (not edit timestamps or kickoff date) for recurring setups.
function latestGame(team, format) {
  return team.games.filter(g => !format || +g.n === format).reduce((best, game) => {
    if (!best) return game;
    const created = Date.parse(game.createdAt || "");
    const previous = Date.parse(best.createdAt || "");
    return Number.isFinite(created) &&
      (!Number.isFinite(previous) || created > previous) ? game : best;
  }, null);
}
function gameSettings(game) {
  if (!game) return {};
  const halves = +game.halves === 1 ? 1 : 2;
  const count = game.shiftCount ?? game.shifts?.length / halves;
  return {
    halves,
    total: +game.total >= 1 && +game.total <= 180 ? +game.total : "",
    shiftCount: Number.isInteger(+count) && +count >= 1 && +count <= 12 ? +count : "",
  };
}
function defaultsFor(team, format) {
  const saved = team.gameSetupPreferences?.[format];
  return saved || gameSettings(latestGame(team, format));
}
const selectOptions = (values, selected, label = String) =>
  '<option value="" disabled' +
  (values.includes(Number(selected)) ? "" : " selected") +
  '>Select…</option>' +
  values.map(v => '<option value="' + v + '"' + (+selected === v ? " selected" : "") + '>' + esc(label(v)) + '</option>').join("");

export function newGame(template) {
  const team = state.team;
  const latest = latestGame(team);
  const initialFormat = latest?.n ?? team.lastGameFormat;
  const defaults = defaultsFor(team, initialFormat);
  const today = new Date();
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
  const methodText = {
    smart: "Suggest starters using saved positions and recent recorded minutes.",
    previous: "Reuse the formation and available starters from a previous game.",
    empty: "Begin with an empty formation and manually assign players.",
  };
  const formHtml = `
    <div class="ng-main">
      <div class="ng-details">
        <label>Game date<input required type="date" name="date" value="${today.toISOString().slice(0, 10)}"></label>
        <label>Start time · optional<input type="time" name="startTime"></label>
        <label>Opponent · optional<input name="opp" maxlength="80" placeholder="Enter opponent"></label>
      </div>
      ${template ? "" : `
        <div class="ng-settings">
          <h3>Game settings</h3>
          <div class="ng-settings-grid">
            <label>Format<select name="n" required>${selectOptions(formats, initialFormat, n => n + "v" + n)}</select></label>
            <label>Halves<select name="halves" required>${selectOptions([1, 2], defaults.halves)}</select></label>
            <label>Game minutes<input type="number" name="total" required min="1" max="180" value="${esc(defaults.total ?? "")}"></label>
            <label id="shiftCountLabel">Shifts per half<input type="number" name="shiftCount" required min="1" max="12" step="1" value="${esc(defaults.shiftCount ?? "")}"></label>
          </div>
          <p id="shiftPreview" aria-live="polite"></p>
        </div>
        <button type="button" class="ng-availability" id="ngAvailability">
          <span class="ng-availability-copy"><strong>Player availability</strong><small id="ngAttendanceSummary"></small></span>
          <span class="ng-edit">Edit <span aria-hidden="true">›</span></span>
        </button>
        <fieldset class="ng-methods">
          <legend>Starting lineup</legend>
          <div class="ng-segments">
            <label><input type="radio" name="opening" value="smart"><span>Smart lineup</span></label>
            <label><input type="radio" name="opening" value="previous"><span>Previous lineup</span></label>
            <label><input type="radio" name="opening" value="empty" checked><span>From scratch</span></label>
          </div>
          <p id="ngMethodHint"></p>
          <label id="ngSource" hidden>Previous game<select name="source"></select></label>
        </fieldset>
      `}
    </div>
    ${template ? "" : `
      <div class="ng-attendance" hidden>
        <small>Choose which players can play, and when.</small>
        <p id="ngAttendanceNotice" hidden></p>
        ${controls(team.roster)}
      </div>
    `}
    <div class="ng-footer"><button type="button" id="ngCancel">Cancel</button></div>
    ${template ? "" : '<div class="ng-attendance-footer" hidden><button type="button" id="ngBack">Cancel</button><button type="button" class="primary" id="ngDone">Done</button></div>'}
  `;
  popup(
    template ? "Copy game" : "New game",
    formHtml,
    template ? "Copy game" : "Create game",
    (d) => {
      if (state.team !== team) return false;
      if (!template && !modal.querySelector(".ng-attendance").hidden) return false;
      const names = team.roster.filter((x, i) => d["p" + i] !== "Out");
      if (
        !template &&
        (!formats.includes(+d.n) ||
          ![1, 2].includes(+d.halves) ||
          !(+d.total >= 1 && +d.total <= 180) ||
          names.length < +d.n ||
          !Number.isInteger(+d.shiftCount) ||
          +d.shiftCount < 1 ||
          +d.shiftCount > 12 ||
          (+d.total * 60) / +d.halves < +d.shiftCount)
      ) {
        alert("Select enough players and a valid shift count (1–12).");
        return false;
      }
      const next = template
        ? { ...copy(template), date: d.date, opp: d.opp.trim() }
        : build(d.date, d.opp.trim(), +d.n, +d.total,
            +d.total / +d.halves / +d.shiftCount, names, +d.halves, +d.shiftCount);
      if (!template) {
        for (const s of next.shifts) for (const slot of s.slots) slot.id = -1;
        if (!configure(next, team.roster, d)) return false;
      }
      state.game = next;
      state.game.startTime = kickoffTime(d.startTime);
      if (!template) {
        state.game.settings = { ...team.rotationPreferences?.[state.game.n] };
        prepare(state.game, d.opening, +d.source);
      } else {
        delete state.game.live;
        state.game.createdAt = state.game.updatedAt = new Date().toISOString();
        delete state.game.playingTime;
        for (const s of state.game.shifts) {
          delete s.locked;
          delete s.locks;
        }
      }
      team.gameSetupPreferences = {
        ...team.gameSetupPreferences,
        [next.n]: gameSettings(next),
      };
      team.lastGameFormat = next.n;
      team.games.unshift(state.game);
      state.shiftIndex = 0;
      change();
      window.scrollTo(0, 0);
    },
  );
  const form = modal.querySelector("form");
  form.classList.add("ng-form");
  const header = form.firstElementChild;
  header.classList.add("ng-header");
  const footer = form.querySelector(".ng-footer");
  const createButton = form.querySelector(":scope > button.primary");
  footer.append(createButton);
  form.querySelector("#ngCancel").onclick = () => modal.close();
  if (template) return;

  const fields = form.elements;
  const mainView = form.querySelector(".ng-main");
  const attendance = form.querySelector(".ng-attendance");
  const attendanceFooter = form.querySelector(".ng-attendance-footer");
  const edit = form.querySelector("#ngAvailability");
  const notice = form.querySelector("#ngAttendanceNotice");
  const title = header.querySelector("h2");
  const close = header.querySelector("button");
  const drafts = new Map();
  let format, snapshot;

  function updateSummary() {
    let available = 0, partial = 0, out = 0;
    for (const row of form.querySelectorAll(".att")) {
      const v = row.querySelector("select").value;
      if (v === "Available") available++;
      else if (v === "Out") out++;
      else partial++;
    }
    form.querySelector("#ngAttendanceSummary").textContent =
      !partial && !out
        ? available + " of " + team.roster.length + " available for the full game"
        : available + " full game · " + partial + " partial · " + out + " out";
  }

  function update() {
    const size = +fields.n.value;
    if (size !== format) {
      if (format) drafts.set(format, {
        halves: fields.halves.value, total: fields.total.value, shiftCount: fields.shiftCount.value,
      });
      format = size;
      const settings = drafts.get(size) || defaultsFor(team, size);
      for (const key of ["halves", "total", "shiftCount"])
        fields[key].value = settings[key] ?? "";
      const opts = fields.source;
      opts.replaceChildren();
      team.games.forEach((g, i) => {
        if (+g.n === size) opts.add(new Option(
          scheduledDate(g) + " · " + (g.opp || "Game") + " · " + formatGameTimestamp(g.updatedAt), i));
      });
      const smart = !!team.roster.some(name => team.profiles?.[size + ":" + name]?.main);
      fields.opening.value = smart ? "smart" : "empty";
      form.querySelector("[value=smart]").disabled = !smart;
      form.querySelector("[value=previous]").disabled = !opts.length;
    }
    const h = +fields.halves.value, n = +fields.shiftCount.value, total = +fields.total.value;
    const valid = [1, 2].includes(h) && Number.isInteger(n) && n >= 1 && n <= 12 &&
      total >= 1 && total <= 180 && total * 60 / h >= n;
    const shifts = Array.from({ length: valid ? h * n : 0 },
      (_, i) => ({ start: i * total / (h * n) }));
    refresh(form, shifts);
    form.querySelector("#shiftCountLabel").firstChild.textContent = h === 1 ? "Shifts per game" : "Shifts per half";
    form.querySelector("#shiftPreview").textContent = valid
      ? (h === 2 ? clock(total / 2) + " per half · " : "") +
        clock(total / h / n) + " per shift · " + h * n + " total shifts" + (h === 2 ? " · Excludes halftime" : "")
      : "Enter game minutes and number of shifts.";
    notice.hidden = shifts.length > 1;
    notice.textContent = "Set at least two shifts in Game settings to select a late arrival or early departure.";
    form.querySelector("#ngSource").hidden = fields.opening.value !== "previous";
    form.querySelector("#ngMethodHint").textContent = methodText[fields.opening.value] || "";
    updateSummary();
  }
  function showAttendance(open, keep = true) {
    if (open) snapshot = [...form.querySelectorAll(".att")].map(row =>
      [...row.querySelectorAll("select")].map(el => el.value));
    else if (!keep && snapshot) {
      form.querySelectorAll(".att").forEach((row, i) => {
        row.querySelector("select").value = snapshot[i][0];
      });
      update();
      form.querySelectorAll(".att").forEach((row, i) => {
        row.querySelectorAll("select")[1].value = snapshot[i][1];
      });
    }
    mainView.hidden = footer.hidden = open;
    attendance.hidden = attendanceFooter.hidden = !open;
    title.textContent = open ? "Player availability" : "New game";
    updateSummary();
    if (open) attendance.querySelector("select")?.focus();
    else edit.focus();
  }
  edit.onclick = () => showAttendance(true);
  form.querySelector("#ngBack").onclick = () => showAttendance(false, false);
  form.querySelector("#ngDone").onclick = () => showAttendance(false);
  close.addEventListener("click", e => {
    if (!attendance.hidden) {
      e.stopPropagation();
      showAttendance(false, false);
    }
  });
  const cancel = e => {
    if (!attendance.hidden) {
      e.preventDefault();
      showAttendance(false, false);
    }
  };
  modal.addEventListener("cancel", cancel);
  modal.addEventListener("close", () => modal.removeEventListener("cancel", cancel), { once: true });
  form.addEventListener("change", update);
  form.addEventListener("input", e => {
    if (e.target.matches('[name="total"],[name="shiftCount"]')) update();
  });
  update();
}
export function details() {
  popup(
    "Game details",
    '<label>Date<input type=date required name=date value="' +
      esc(state.game.date) +
      '"></label><label>Start time · optional<input type=time name=startTime value="' +
      esc(kickoffTime(state.game.startTime)) +
      '"></label><label>Opponent · optional<input name=opp maxlength=80 value="' +
      esc(state.game.opp) +
      '"></label><button type=button data-action="removeGame">Delete game</button> ',
    "Save",
    (d) => {
      state.game.date = d.date;
      state.game.startTime = kickoffTime(d.startTime);
      state.game.opp = d.opp.trim();
      change();
    },
  );
}
// Store UTC timestamps and show them in the coach's local time zone.
export function formatGameTimestamp(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(date);
}
export function gameRecency(game) {
  const value = Date.parse(game.updatedAt || game.createdAt || "");
  return Number.isFinite(value) ? value : -Infinity;
}
// Only deletion confirmations expire; errors and later status messages stay visible.
let deleteNoticeTimer;
function showDeleteNotice(persisted) {
  clearTimeout(deleteNoticeTimer);
  const feedback = $("#feedback");
  const message = persisted
    ? "Game successfully deleted."
    : "Unsaved game removed.";
  feedback.textContent = message;
  deleteNoticeTimer = setTimeout(() => {
    if (feedback.textContent === message) feedback.textContent = "";
    const status = $("#status").textContent;
    if (
      status === "Game successfully deleted" ||
      status === "Game deleted · unsaved changes remain"
    ) {
      statusText(state.dirty ? "Unsaved changes" : "Saved");
    }
  }, 5000);
}
export function removeGame() {
  removeListedGame(state.team?.games.indexOf(state.game));
}
export async function removeListedGame(index) {
  if (state.busy) return;
  const team = state.team;
  const game = state.team?.games[index];
  if (!game) return;
  const timestamp = formatGameTimestamp(game.updatedAt || game.createdAt);
  // Replace the browser confirmation with the app's themed dialog.
  const previous = modal.open ? modal.innerHTML : null;
  const previousNodes = previous !== null ? [...modal.childNodes] : [];
  const icon = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>';
  modal.innerHTML = `<div class="delete-confirm" role="document">
    <div class="delete-heading"><span class="delete-icon">${icon}</span><h2 id="delete-title">Delete game</h2><button type="button" id="deleteClose" aria-label="Close">×</button></div>
    <p class="delete-question">Delete this game and all its shifts?</p>
    <div class="delete-details"><strong>${esc(scheduledDate(game) + (game.opp ? " vs " + game.opp : ""))}</strong><small>${esc(game.n + "v" + game.n + " · " + game.total + " min")}</small>${timestamp ? `<small class="delete-edited">Last edited: ${esc(timestamp)}</small>` : ""}</div>
    <p class="delete-info">This change is saved automatically.</p>
    <div class="delete-actions"><button type="button" id="deleteCancel">Cancel</button><button type="button" id="deleteAccept">${icon} Delete game</button></div>
  </div>`;
  const oldLabel = modal.getAttribute("aria-labelledby");
  modal.setAttribute("aria-labelledby", "delete-title");
  if (!modal.open) modal.showModal();
  const accepted = await new Promise(resolve => {
    const finish = yes => {
      modal.removeEventListener("cancel", cancel);
      modal.removeEventListener("close", closed);
      if (oldLabel === null) modal.removeAttribute("aria-labelledby");
      else modal.setAttribute("aria-labelledby", oldLabel);
      if (!yes && previous !== null && modal.open) modal.replaceChildren(...previousNodes);
      else if (modal.open) modal.close();
      resolve(yes);
    };
    const cancel = e => { e.preventDefault(); finish(false); };
    const closed = () => finish(false);
    modal.addEventListener("cancel", cancel);
    modal.addEventListener("close", closed);
    modal.querySelector("#deleteClose").onclick = () => finish(false);
    modal.querySelector("#deleteCancel").onclick = () => finish(false);
    modal.querySelector("#deleteAccept").onclick = () => finish(true);
    modal.querySelector("#deleteCancel").focus();
  });
  if (!accepted || state.busy || state.team !== team) return;
  const actualIndex = team.games.indexOf(game);
  if(actualIndex<0)return;
  team.games.splice(actualIndex,1);
  if(state.game===game){state.game=null;state.shiftIndex=0;}
  change(false);
  undoable("Game removed.",()=>{if(state.teams.includes(team)&&!team.games.includes(game))team.games.splice(Math.min(actualIndex,team.games.length),0,game);});
}
export function openGame(i) {
  state.game = state.team.games[i];
  state.shiftIndex = 0;
  screens.draw();
}
