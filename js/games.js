import { controls, refresh, configure } from "./availability.js";
import { kickoffTime, scheduledDate } from "./schedule.js";
import {
  clock,
  screens,
  copy,
  popup,
  options,
  state,
  modal,
  esc,
  $,
  statusText,
} from "./shared.js";
import { change, deleteSavedGame } from "./supabase.js";
import { prepare } from "./coaching.js";
import { build } from "./lineup.js";
export function newGame(template) {
  // Prefer the most recently created game, not the most recently edited.
  const latest = state.team.games.reduce((best, game) => {
    if (!best) return game;
    const created = Date.parse(game.createdAt || "");
    const previous = Date.parse(best.createdAt || "");
    return Number.isFinite(created) &&
      (!Number.isFinite(previous) || created > previous)
      ? game
      : best;
  }, null);
  const halves = latest ? (Number(latest.halves) === 1 ? 1 : 2) : "";
  const count = latest?.shiftCount ?? latest?.shifts?.length / halves;
  const shiftDefault =
    Number.isInteger(count) && count >= 1 && count <= 12 ? count : "";
  const selectOptions = (values, selected) =>
    '<option value="" disabled' +
    (values.includes(Number(selected)) ? "" : " selected") +
    ">Select…</option>" +
    options(values, selected);
  let now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  popup(
    template ? "Copy game" : "New game",
    '<label>Game date<input required type=date name=date value="' +
      now.toISOString().slice(0, 10) +
      '"></label><label>Start time · optional<input type=time name=startTime></label><label>Opponent · optional<input name=opp maxlength=80></label>' +
      (template
        ? ""
        : "<label>Players per side<select name=n required>" +
          selectOptions([5, 7, 9, 11], latest?.n) +
          "</select></label><label>Number of halves<select name=halves required>" +
          selectOptions([1, 2], halves) +
          '</select></label><div class=row><label>Game minutes<input type=number name=total required min=1 max=180 value="' +
          esc(latest?.total ?? "") +
          '"></label><label id=shiftCountLabel>Shifts per half<input type=number name=shiftCount required min=1 max=12 step=1 value="' +
          shiftDefault +
          '"></label></div><p><span id=shiftPreview></span> Exclude halftime.</p><details><summary>Available players</summary>' +
          controls(state.team.roster) +
          `</details><fieldset class=starts><legend>Choose your starting lineup</legend>
 <label><input type=radio name=opening value=smart> <b>Smart lineup</b><small>Saved roles and recent recorded minutes. Uncovered roles stay open.</small></label>
 <label><input type=radio name=opening value=previous> <b>Previous lineup</b><small>Copy available starters and formation.</small><select name=source></select></label>
 <label><input type=radio name=opening value=empty checked> <b>Start from scratch</b><small>Everyone starts on the bench.</small></label></fieldset>`),
    "Create lineup",
    (d) => {
      let names = state.team.roster.filter((x, i) => d["p" + i] !== "Out");
      if (
        !template &&
        (![5, 7, 9, 11].includes(+d.n) ||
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
        ? { ...copy(template), date: d.date, opp: d.opp }
        : build(
            d.date,
            d.opp.trim(),
            +d.n,
            +d.total,
            +d.total / +d.halves / +d.shiftCount,
            names,
            +d.halves,
            +d.shiftCount,
          );
      if (!template) {
        for (const s of next.shifts) for (const slot of s.slots) slot.id = -1;
        if (!configure(next, state.team.roster, d)) return false;
      }
      state.game = next;
      state.game.startTime = kickoffTime(d.startTime);
      if (!template)
        state.game.settings = {
          ...state.team.rotationPreferences?.[state.game.n],
        };
      if (!template) prepare(state.game, d.opening, +d.source);
      if (template) {
        delete state.game.live;
        state.game.createdAt = state.game.updatedAt = new Date().toISOString();
        // A duplicate retains the source plan and its development assignments.
        delete state.game.playingTime;
        for (const s of state.game.shifts) {
          delete s.locked;
          delete s.locks;
        }
      }
      state.team.games.unshift(state.game);
      state.shiftIndex = 0;
      change();
      window.scrollTo(0, 0);
    },
  );
  if (!template) {
    const form = modal.querySelector("form");
    let format;
    const update = () => {
      const size = +form.elements.n.value;
      if (size !== format) {
        format = size;
        const opts = form.elements.source;
        opts.replaceChildren();
        state.team.games.forEach((g, i) => {
          if (g.n === size)
            opts.add(
              new Option(
                scheduledDate(g) +
                  " · " +
                  (g.opp || "Game") +
                  " · " +
                  formatGameTimestamp(g.updatedAt),
                i,
              ),
            );
        });
        const smart = !!state.team.roster.some(
          (name) => state.team.profiles?.[size + ":" + name]?.main,
        );
        form.elements.opening.value = smart ? "smart" : "empty";
        form.querySelector("[value=smart]").disabled = !smart;
        form.querySelector("[value=previous]").disabled = !opts.length;
        opts.hidden = !opts.length;
        opts.onchange = () => (form.elements.opening.value = "previous");
      }
      const h = +form.elements.halves.value,
        n = +form.elements.shiftCount.value,
        total = +form.elements.total.value;
      refresh(
        form,
        Array.from(
          {
            length:
              n > 0 && n <= 12 && Number.isInteger(n) && total > 0 ? h * n : 0,
          },
          (_, i) => ({ start: (i * total) / (h * n) }),
        ),
      );
      form.querySelector("#shiftCountLabel").firstChild.textContent =
        h === 1 ? "Shifts per game" : "Shifts per half";
      form.querySelector("#shiftPreview").textContent =
        h > 0 && total > 0 && n > 0 && Number.isInteger(n)
          ? `${clock(total / h / n)} per shift (approx. to nearest second) · ${h * n} total shifts.`
          : "Enter a valid duration and shift count.";
    };
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    update();
  }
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
      if (!template) {
        for (const s of next.shifts) for (const slot of s.slots) slot.id = -1;
        if (!configure(next, state.team.roster, d)) return false;
      }
      state.game = next;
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
  const description =
    scheduledDate(game) +
    (game.opp ? " vs " + game.opp : "") +
    " · " +
    game.n +
    "v" +
    game.n +
    " · " +
    game.total +
    " min" +
    "\n" +
    (timestamp
      ? "Last edited " + timestamp
      : "Saved list position " + (index + 1));
  if (
    !confirm(
      "Delete this game and all its shifts?\n\n" +
        description +
        "\n\nSaved games are deleted immediately. Other unsaved changes are not saved.",
    )
  )
    return;
  if (modal.open) modal.close();
  const wasDirty = state.dirty;
  let persisted;
  try {
    persisted = await deleteSavedGame(team, game);
  } catch (error) {
    $("#feedback").textContent = "Delete failed: " + error.message;
    statusText(
      wasDirty ? "Unsaved changes · delete failed" : "Delete failed · retry",
    );
    return;
  }
  const actualIndex = team.games.indexOf(game);
  if (actualIndex < 0) return;
  team.games.splice(actualIndex, 1);
  if (state.game === game) {
    state.game = null;
    state.shiftIndex = 0;
  }
  if (modal.open) modal.close();
  if (!persisted) change(false);
  else {
    state.dirty = wasDirty;
    screens.draw();
    statusText(
      wasDirty
        ? "Game deleted · unsaved changes remain"
        : "Game successfully deleted",
    );
  }
  showDeleteNotice(persisted);
}
export function openGame(i) {
  state.game = state.team.games[i];
  state.shiftIndex = 0;
  screens.draw();
}
