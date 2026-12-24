import { present } from "./availability.js";
import {
  main,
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
function upcoming(g) {
  const l = g.live,
    next = g.shifts[(l?.index || 0) + 1];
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
function tick() {
  const g = state.game,
    el = main.querySelector("#matchClock");
  if (!g || !el) return;
  const l = g.live,
    t = elapsed(g);
  el.textContent = clock(t);
  if (!l || l.done) return;
  const next = g.shifts[l.index + 1];
  const half = g.halves !== 1 && !l.second && t >= g.total / 2;
  const due = next && next.start <= t;
  const msg = main.querySelector("#reminder");
  msg.textContent =
    t >= g.total
      ? "Full time · Review minutes"
      : half
        ? "Halftime · Clock paused"
        : due
          ? "Change due now"
          : next
            ? "Next change in " + clock(next.start - t)
            : "Final shift";
  msg.classList.toggle("due", !!(due || half || t >= g.total));
  const pause = main.querySelector("#pause");
  pause.textContent = half ? "Start second half" : l.since ? "Pause" : "Resume";
  pause.disabled = t >= g.total;
  const button = main.querySelector("#confirmShift");
  if (button)
    button.disabled =
      t >= g.total ||
      (next.start >= g.total / 2 && g.halves !== 1 && !l.second);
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
 <div class=row><strong id=matchClock></strong>${l && !l.done ? "<button id=pause>Pause</button>" : ""}</div>
 ${
   l?.done
     ? "<p>Actual minutes recorded. Save to sync.</p><button data-action=playingTime>Playing time history</button>"
     : g.unplanned
       ? "<p>Build a sub plan or copy the opening lineup to every shift before kickoff.</p><button class=primary data-action=subTab>Build sub plan</button> <button data-action=carry>Copy starters</button>"
       : `<div id=reminder role=status></div>${next ? "<h3>Next shift · " + clock(next.start) + "</h3>" : ""}${upcoming(g)}
 ${
   !l
     ? '<button class="primary wide" id=startMatch>Start match</button>'
     : `
 ${next ? '<button class="primary wide" id=confirmShift>Confirm next shift</button>' : ""}
 <div class=row><button id=adjust>Adjust lineup</button><button data-action=rotate>Replan</button><button id=finish>End game</button></div>`
 }
 <small>Confirm changes as they happen. Save to sync the clock and minutes.</small>`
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
  on("pause", () => {
    const t = elapsed(g);
    l.base = t;
    if (g.halves !== 1 && !l.second && t >= g.total / 2) {
      l.second = true;
      l.since = Date.now();
    } else l.since = l.since ? null : Date.now();
    change();
  });
  on("confirmShift", () => {
    const t = elapsed(g);
    if (
      t < next.start - 1 / 60 &&
      !confirm("Make these changes early at " + clock(t) + "?")
    )
      return;
    l.index++;
    l.current = copy(next);
    record(g, t);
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
        record(g, elapsed(g));
        change();
      },
    );
  });
  on("finish", () => {
    const t = elapsed(g);
    if (
      !confirm(
        "End at " +
          clock(t) +
          " and record actual minutes?" +
          (g.playingTime?.actual ? " This replaces the previous record." : ""),
      )
    )
      return;
    Object.assign(l, { base: t, since: null, done: true });
    g.playingTime = {
      ...g.playingTime,
      actual: totals(g, t),
      recordedAt: new Date().toISOString(),
    };
    change();
  });
  tick();
}
