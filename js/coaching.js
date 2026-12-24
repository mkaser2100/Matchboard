import { present, clean } from "./availability.js";
import {
  compareSchedule,
  earlierGame,
  formatKickoff,
  scheduledDate,
} from "./schedule.js";
import { state, esc, copy, main, positionNumber, popup } from "./shared.js";
import { historyGames, historyRows } from "./playingTime.js";
import { change } from "./supabase.js";
export const complete = (g) => g.shifts[0].slots.every((p) => p.id >= 0);
export function gamesHome(team, row) {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  const today = d.toISOString().slice(0, 10);
  const items = team.games
    .map((g, i) => ({ g, i }))
    .sort((a, b) => compareSchedule(a.g, b.g));
  const upcoming = items.filter(
    ({ g }) =>
      (g.date >= today || (g.live && !g.live.done)) && !g.playingTime?.actual,
  );
  const past = items.filter((x) => !upcoming.includes(x));
  const next = upcoming.find((x) => x.g.live && !x.g.live.done) || upcoming[0];
  const list = (xs) => xs.map(({ g, i }) => row(g, i)).join("");
  let hero = "";
  if (next) {
    const { g, i } = next;
    const count = g.shifts[0].slots.filter((p) => p.id >= 0).length;
    const gaps =
      g.settings?.mode === "Custom"
        ? g.names.filter((name, id) => {
            const target = g.profiles?.[g.n + ":" + name]?.target;
            const total = g.shifts.reduce(
              (sum, s) =>
                sum + (s.slots.some((p) => p.id === id) ? s.end - s.start : 0),
              0,
            );
            return Number.isFinite(target) && Math.abs(total - target) > 0.001;
          }).length
        : 0;
    hero = `<section class="upnext"><div><b>${g.live ? "IN PROGRESS" : "UP NEXT"} &nbsp; / &nbsp; ${esc(scheduledDate(g))}${formatKickoff(g) ? "" : " · Time TBD"}</b><h2>${g.opp ? "vs. " + esc(g.opp) : "Game plan"}</h2>
 <p>${g.n}v${g.n} · ${esc(g.shifts[0].f)} · ${g.total} min · ${g.names.length} available</p>
 <small>${count}/${g.n} starters · ${g.live ? "In progress" : g.unplanned ? "Sub plan needed" : gaps ? gaps + " targets to review" : "Sub plan available"} · Updated ${esc(g.updatedAt || g.createdAt ? new Date(g.updatedAt || g.createdAt).toLocaleString() : "time unavailable")}</small></div>
 <div><button class=primary data-action=openGame data-index=${i}>Continue planning →</button><button data-action=kickoff data-index=${i}>Game day</button><button data-action=gameMenu data-index=${i} aria-label="Game options">•••</button></div></section>`;
  }
  return `<div class="team-games"><div class="team-section-heading"><h2>Games</h2><button class="${hero ? "" : "primary"}" data-action=newGame>+ New game</button></div>${hero}
 ${upcoming.length > 1 ? "<h3>Upcoming games</h3>" + list(upcoming.filter((x) => x !== next)) : ""}
 ${past.length ? "<details " + (!next ? "open" : "") + "><summary>Previous games · " + past.length + "</summary>" + list(past) + "</details>" : ""}
 ${!items.length ? "<p>Create a game to start planning.</p>" : ""}</div>`;
}
export function prepare(g, mode, previous) {
  const team = state.team,
    s = g.shifts[0];
  g.unplanned = true;
  if (mode === "previous") {
    const old = team.games[previous];
    if (!old || old.n !== g.n) return;
    const source = old.shifts[0];
    s.f = source.f;
    s.baseFormation = source.baseFormation;
    g.positionNames = copy(old.positionNames || {});
    s.slots = source.slots.map((p, i) => ({
      ...p,
      number:
        p.number ??
        old.positionNumbers?.[i] ??
        (old.n === 9 && i === 6 ? 10 : i + 1),
      subs: [],
      id: present(g, g.names.indexOf(old.names[p.id]), s)
        ? g.names.indexOf(old.names[p.id])
        : -1,
    }));
  } else {
    s.slots.forEach((p) => (p.id = -1));
    if (mode === "smart") {
      const games = historyGames(team, {
        format: g.n,
        mode: "actual",
        limit: Infinity,
        today: g.date,
      })
        .filter((old) => earlierGame(old, g))
        .slice(0, 5);
      const share = new Map(
        historyRows(team, games, "actual").map((r) => [
          r.name,
          r.percent ?? 0.65,
        ]),
      );
      // Minimum cost matching across all positions. Leave uncovered roles vacant.
      const scores = g.names.map((name, i) => {
        if (!present(g, i, s)) return s.slots.map(() => 0);
        const p = team.profiles?.[g.n + ":" + name] || {};
        return s.slots.map(({ number: r }) => {
          const paired = (a, b) =>
            a &&
            (((a === 2 || a === 3) && (b === 2 || b === 3)) ||
              ((a === 4 || a === 5) && (b === 4 || b === 5)));
          const rank =
            p.main === r
              ? 0
              : paired(p.main, r)
                ? 1
                : r === 1
                  ? p.gk
                    ? 2
                    : 99
                  : [p.alt, p.alt2].some((v) => v === r || paired(v, r))
                    ? 2
                    : 99;
          return rank === 99 ? 0 : 100 - 5 * rank - (share.get(name) ?? 0.65);
        });
      });
      let best = new Map([[0, { score: 0, picks: [] }]]);
      scores.forEach((values, id) => {
        for (const [mask, prior] of [...best])
          values.forEach((v, j) => {
            const bit = 1 << j,
              key = mask | bit;
            if (!v || mask & bit || best.get(key)?.score >= prior.score + v)
              return;
            best.set(key, {
              score: prior.score + v,
              picks: [...prior.picks, [id, j]],
            });
          });
      });
      for (const [id, j] of [...best.values()].sort(
        (a, b) => b.score - a.score,
      )[0].picks)
        s.slots[j].id = id;
    }
  }
  syncOpening(g);
}
export function syncOpening(g) {
  if (!g?.unplanned) {
    if (g) delete g.rosterNeedsReplan;
    return;
  }
  if (g.rosterNeedsReplan || g.shifts.some((s) => s.locked || s.locks?.length))
    return;
  const { slots, f, baseFormation } = g.shifts[0];
  for (const s of g.shifts.slice(1)) {
    Object.assign(s, { slots: copy(slots), f, baseFormation });
    clean(g, s);
  }
}
export function bindBench() {
  const s = state.game.shifts[state.shiftIndex];
  function swap(id, i) {
    const slot = s.slots[i];
    if (s.locked || [id, slot.id].some((v) => s.locks?.includes(v)))
      return alert("Unlock this assignment first.");
    for (const p of s.slots) p.subs = p.subs.filter((v) => v !== id);
    slot.id = id;
    change();
  }
  for (const b of main.querySelectorAll("[data-bench]")) {
    const id = +b.dataset.bench;
    b.onclick = (e) => {
      if (b.dataset.moved === "yes" && e.detail) return;
      popup(
        "Bring on " + esc(state.game.names[id]),
        "<label>Replace<select name=slot>" +
          s.slots
            .map(
              (p, i) =>
                `<option value="${i}">#${positionNumber(i)} · ${esc(state.game.names[p.id] || "Open")}</option>`,
            )
            .join("") +
          "</select></label>",
        "Assign player",
        (d) => swap(id, +d.slot),
      );
    };
    b.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      b.dataset.moved = "no";
      b.setPointerCapture(e.pointerId);
      let target;
      b.onpointermove = (v) => {
        if (Math.hypot(v.clientX - e.clientX, v.clientY - e.clientY) < 7)
          return;
        b.dataset.moved = "yes";
        b.style.transform =
          "translate(" +
          (v.clientX - e.clientX) +
          "px," +
          (v.clientY - e.clientY) +
          "px)";
        target?.classList.remove("drop");
        target = document
          .elementsFromPoint(v.clientX, v.clientY)
          .find((el) => el.matches(".player"));
        target?.classList.add("drop");
      };
      b.onpointerup = b.onpointercancel = (v) => {
        b.onpointermove = null;
        b.style.transform = "";
        target?.classList.remove("drop");
        if (target && v.type === "pointerup") swap(id, +target.dataset.i);
      };
    };
  }
}
