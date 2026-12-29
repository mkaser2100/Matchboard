import { plannedMinutes } from "./playingTime.js";
import { present } from "./availability.js";
import {
  main,
  modal,
  state,
  clock,
  esc,
  copy,
  positionNumber,
  popup,
  roleFor,
} from "./shared.js";
import { change } from "./supabase.js";
import { shiftChanges } from "./matchView.js?v=availability1";

export function elapsed(g, now = Date.now()) {
  const l = g.live;
  if (!l) return 0;
  const limit = g.halves !== 1 && !l.second ? g.total / 2 : g.total;
  return Math.min(
    limit,
    l.base + (l.since ? Math.max(0, now - l.since) / 60000 : 0),
  );
}
export function totals(g, at) {
  const minutes = g.names.map(() => 0),
    log = g.live.log;
  log.forEach(({ ids, time }, i) => {
    const duration = (log[i + 1]?.time ?? at) - time;
    for (const id of ids) minutes[id] += duration;
  });
  return minutes;
}
function record(g, time) {
  g.live.log.push({ time, ids: g.live.current.slots.map((p) => p.id) });
}
function actual(g) {
  return g.live?.current || g.shifts[0];
}
function upcoming(g, index) {
  const next = g.shifts[index];
  if (!next) return "<p>No more planned changes.</p>";
  const diff = shiftChanges(
    { names: g.names, shifts: [actual(g), next] },
    1,
    positionNumber,
  );
  const name = (p) => esc(g.names[p.id]);
  const off = diff.off.slice();
  const changes = diff.on.map((p) => {
    let i = off.findIndex((q) => q.number === p.number);
    if (i < 0)
      i = off.findIndex(
        (q) => !diff.on.some((entry) => entry.number === q.number),
      );
    return [p, off.splice(Math.max(0, i), 1)[0]];
  });
  return `<div class=changes><b>Off</b><b>On</b><b>Position</b>
 ${changes.map(([p, out]) => `<span>${name(out)}</span><strong>${name(p)}</strong><span>#${p.number} · ${esc(roleFor(p.number, next))}</span>`).join("")}</div>
 ${diff.moves.map((p) => `<p>${name(p)} · #${p.from} → #${p.number}</p>`).join("")}
 ${!diff.on.length && !diff.moves.length ? "<p>No changes</p>" : ""}`;
}
function halftimeIndex(g) {
  return g.halves === 1
    ? -1
    : g.shifts.findIndex((s) => Math.abs(s.start - g.total / 2) < 1e-7);
}

function startSecond(g) {
  const l = g.live,
    index = halftimeIndex(g);
  if (index < 1) return false;
  // A skipped first-half confirmation must never be inferred from the clock.
  if (index > l.index + 1) l.missedShift = true;
  delete l.undoSub;
  l.second = true;
  l.index = index;
  l.current = copy(g.shifts[index]);
  record(g, g.total / 2);
  return true;
}

function editClock(g) {
  const l = g.live,
    half = g.total / 2,
    two = g.halves !== 1;
  const last = l.log.at(-1).time;
  const floor = Math.max(last, l.second ? half : 0);
  const initial = elapsed(g);
  const wasSecond = !!l.second;
  popup(
    "Edit clock",
    `
    ${
      two
        ? `<label>Period<select name="period">
      <option value="1" ${l.second ? "disabled" : ""}>First half</option>
      <option value="2" ${l.second ? "selected" : ""}>Second half</option>
    </select></label>`
        : ""
    }
    <label>Time from kickoff (MM:SS)
      <input name="time" required value="${clock(initial)}" autocomplete="off">
    </label>
    <div class="row">${[-60, -30, 30, 60]
      .map(
        (s) =>
          `<button type="button" data-seconds="${s}">${s > 0 ? "+" : "−"}${Math.abs(s) === 60 ? "1 min" : "30 sec"}</button>`,
      )
      .join("")}</div>
    <p id="clockHelp"></p><p role="alert"></p>`,
    "Update clock",
    (data) => {
      const second = data.period === "2";
      const lower = second ? Math.max(floor, half) : floor;
      const upper = two && !second ? half : g.total;
      const seconds = parseTime(data.time);
      const error = modal.querySelector("[role=alert]");
      if (!(
        seconds >= Math.ceil(lower * 60 - 1e-7) &&
        seconds <= Math.round(upper * 60)
      )) {
        error.textContent = `Enter a time from ${clock(Math.ceil(lower * 60 - 1e-7) / 60)} to ${clock(upper)}. You can't go back past a lineup change.`;
        return false;
      }
      if (second && !l.second && !startSecond(g)) {
        error.textContent = "No halftime lineup found.";
        return false;
      }
      const running =
        !!l.since && initial < (two && !wasSecond ? half : g.total);
      l.base = seconds / 60;
      l.since = running && l.base < upper ? Date.now() : null;
      change();
    },
  );
  const { time, period } = modal.querySelector("form").elements;
  function parseTime(value) {
    const m = /^(\d+):([0-5]\d)$/.exec(value.trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  }
  function refresh() {
    const second = period?.value === "2";
    modal.querySelector("#clockHelp").textContent =
      second && !wasSecond
        ? `The second-half lineup starts at ${clock(half)}. Earlier missed subs stay unconfirmed.`
        : "Extra time goes to the current lineup. Scheduled sub times stay the same.";
  }
  if (period)
    period.onchange = () => {
      time.value = clock(period.value === "2" ? half : initial);
      refresh();
    };
  for (const b of modal.querySelectorAll("[data-seconds]"))
    b.onclick = () => {
      const t = parseTime(time.value);
      if (Number.isFinite(t))
        time.value = clock(Math.max(0, t + Number(b.dataset.seconds)) / 60);
    };
  refresh();
}

function finish(g) {
  const l = g.live,
    at = l ? elapsed(g) : g.total;
  const complete = l && !l.missedShift && l.index === g.shifts.length - 1;
  const existing = g.playingTime?.actual;
  popup(
    "Finish game?",
    `
    <p>Which minutes should appear under Actual in Playing time?</p>
    ${
      l
        ? `<label class="row" style="min-height:44px;cursor:pointer"><input style="accent-color:var(--mint);width:20px;height:20px" type="radio" name="source" value="tracked" ${complete ? "checked" : ""}>Actual minutes through ${clock(at)}</label>
      ${complete ? "" : "<small>Some shifts were not confirmed.</small>"}`
        : ""
    }
    <label class="row" style="min-height:44px;cursor:pointer"><input style="accent-color:var(--mint);width:20px;height:20px" type="radio" name="source" value="planned" ${complete ? "" : "checked"}>Planned minutes · full game</label>
    <p>${existing ? "This replaces previously recorded minutes." : "Your sub plan stays unchanged."}</p>
    <button type="button" data-action="close">Cancel</button> `,
    "Finish game",
    ({ source }) => {
      const tracked = source === "tracked";
      const actual = tracked ? totals(g, at) : plannedMinutes(g);
      if (!l) {
        const index = g.shifts.length - 1;
        g.live = {
          index,
          current: copy(g.shifts[index]),
          log: [],
          second: g.halves !== 1,
        };
      }
      Object.assign(g.live, { base: at, since: null, done: true });
      delete g.live.undoSub;
      g.playingTime = {
        ...g.playingTime,
        actual,
        source,
        recordedAt: new Date().toISOString(),
      };
      change();
    },
  );
}

function tick() {
  const g = state.game,
    el = main.querySelector("#matchClock");
  if (!g || !el) return;
  const l = g.live,
    t = elapsed(g);
  el.textContent = clock(t);
  if (!l || l.done) return;
  const next = g.shifts[l.index + 1];
  const atBreak = !l.second && l.index + 1 === halftimeIndex(g);
  const half = g.halves !== 1 && !l.second && t >= g.total / 2;
  // At halftime preview the actual restart, even if earlier subs were missed.
  const preview = main.querySelector("#nextPreview");
  if (preview && half && !preview.dataset.half) {
    preview.dataset.half = "true";
    preview.innerHTML =
      "<h3>Second-half lineup changes</h3>" + upcoming(g, halftimeIndex(g));
  }
  const due = next && next.start <= t;
  const msg = main.querySelector("#reminder");
  msg.textContent =
    t >= g.total
      ? "Full time · Review minutes"
      : half
        ? "Halftime · Clock paused"
        : due
          ? "Change due now"
          : atBreak
            ? "Halftime in " + clock(next.start - t)
            : next
              ? "Next change in " + clock(next.start - t)
              : "Final shift";
  msg.classList.toggle("due", !!(due || half || t >= g.total));
  const pause = main.querySelector("#pause");
  pause.textContent = half ? "Start second half" : l.since ? "Pause" : "Resume";
  pause.disabled = t >= g.total;
  const button = main.querySelector("#confirmShift");
  if (button) button.hidden = half || atBreak || t >= g.total;
}
setInterval(tick, 500);
export function gameDay() {
  const g = state.game,
    l = g.live,
    index = l?.index || 0,
    next = g.shifts[index + 1];
  const layout = main.querySelector(".layout"),
    pitch = layout.querySelector("#pitch");
  layout.classList.add("sideline");
  layout.querySelector(".fieldbar").remove();
  layout.querySelector("#hint").remove();
  pitch.querySelectorAll(".player").forEach((b, i) => {
    const p = actual(g).slots[i];
    b.querySelector("span:last-of-type").textContent = g.names[p.id];
    b.querySelector("small").textContent = "";
    b.style.left = p.x + "%";
    b.style.top = p.y + "%";
    b.disabled = true;
  });
  const panel = layout.querySelector("aside");
  panel.innerHTML = `<section><b>${l?.done ? "FULL TIME" : g.halves === 1 ? "MATCH" : l?.second ? "SECOND HALF" : "FIRST HALF"} · SHIFT ${index + 1} OF ${g.shifts.length}</b>
 <div class=row><strong id=matchClock></strong>${l && !l.done ? "<button id=editClock>Edit clock</button><button id=pause>Pause</button>" : ""}</div>
 ${
   l?.done
     ? `<p>${g.playingTime?.source === "planned" ? "Planned minutes saved as actual." : "Actual minutes recorded."}</p><button data-action=playingTime>Playing time history</button>`
     : g.unplanned
       ? "<p>Build a sub plan or copy the opening lineup to every shift before kickoff.</p><button class=primary data-action=subTab>Build sub plan</button> <button data-action=carry>Copy starters</button>"
       : `<div id=reminder role=status></div><div id=nextPreview>${next ? "<h3>Next shift · " + clock(next.start) + "</h3>" : ""}${upcoming(g, index + 1)}</div>
 ${
   !l
     ? `<button class="primary wide" id=startMatch>Start match</button>
       <button class="wide" id=finish>Finish game</button>`
     : `
 ${next && (l.second || index + 1 !== halftimeIndex(g)) ? '<button class="primary wide" id=confirmShift>Send subs on →</button>' : ""}
 ${l.undoSub ? '<button class="wide" id=undoSub>Undo last substitution</button>' : ""}
 <div class=row><button id=adjust>Adjust lineup</button><button data-action=rotate>Replan</button><button id=finish>Finish game</button></div>`
 }
 <small>Confirm each shift when it starts.</small>`
 }
 </section>`;
  const on = (id, fn) => {
    const el = panel.querySelector("#" + id);
    if (el) el.onclick = fn;
  };
  on("startMatch", () => {
    if (g.playingTime?.actual)
      return alert(
        "This game already has recorded minutes. Duplicate it for a new match.",
      );
    g.live = {
      base: 0,
      since: Date.now(),
      index: 0,
      current: copy(g.shifts[0]),
      log: [],
    };
    record(g, 0);
    change();
  });
  on("editClock", () => editClock(g));
  on("pause", () => {
    const t = elapsed(g);
    if (g.halves !== 1 && !l.second && t >= g.total / 2) {
      if (!startSecond(g)) return alert("No halftime lineup found.");
      l.since = Date.now();
    } else l.since = l.since ? null : Date.now();
    l.base = t;
    change();
  });
  on("confirmShift", () => {
    const t = elapsed(g);
    if (
      t < next.start - 1 / 60 &&
      !confirm("Make these changes early at " + clock(t) + "?")
    )
      return;
    if (t >= g.total || (!l.second && g.halves !== 1 && t >= g.total / 2))
      return;
    l.undoSub = { index: l.index, current: l.current };
    l.index++;
    l.current = copy(next);
    record(g, t);
    change();
  });
  on("undoSub", () => {
    if (!l.undoSub) return;
    Object.assign(l, l.undoSub);
    delete l.undoSub;
    l.log.pop();
    change();
  });
  on("adjust", () => {
    popup(
      "Adjust current lineup",
      l.current.slots
        .map(
          (p, i) =>
            `<label>#${positionNumber(i, l.current)}<select name="slot${i}">${g.names.map((n, j) => (!present(g, j, g.shifts[l.index]) ? "" : `<option value="${j}" ${p.id === j ? "selected" : ""}>${esc(n)}</option>`)).join("")}</select></label>`,
        )
        .join("") +
        "<p>Changes take effect now. Future shifts stay as planned.</p>",
      "Confirm changes",
      (d) => {
        const ids = l.current.slots.map((_, i) => +d["slot" + i]);
        if (new Set(ids).size !== g.n) {
          alert("Select each player only once.");
          return false;
        }
        ids.forEach((id, i) => (l.current.slots[i].id = id));
        delete l.undoSub;
        record(g, elapsed(g));
        change();
      },
    );
  });
  on("finish", () => finish(g));
  tick();
}
