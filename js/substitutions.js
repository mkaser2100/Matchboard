import { positionNumber, roleLabel } from "./shared.js";
import { state, nameOf } from "./shared.js";
import { change } from "./supabase.js";
export function minutes(shifts = state.game.shifts) {
  let a = state.game.names.map(() => 0);
  for (let s of shifts) for (let p of s.slots) a[p.id] += s.end - s.start;
  return a;
}
export function rotate() {
  if (
    !confirm(
      "Keep shift 1 and rebuild all later shifts to balance minutes? This also rotates the goalkeeper.",
    )
  )
    return;
  let first = state.game.shifts[0];
  for (let h = 1; h < state.game.shifts.length; h++) {
    let s = state.game.shifts[h],
      prev = state.game.shifts[h - 1].slots,
      m = minutes(state.game.shifts.slice(0, h)),
      idx = (id) => prev.findIndex((p) => p.id === id);
    let chosen = state.game.names
      .map((_, i) => i)
      .sort(
        (a, b) =>
          m[a] - m[b] ||
          Number(idx(a) >= 0) - Number(idx(b) >= 0) ||
          ((a + h) % m.length) - ((b + h) % m.length),
      )
      .slice(0, state.game.n);
    let incoming = chosen.filter((id) => idx(id) < 0);
    s.f = first.f;
    s.baseFormation = first.baseFormation;
    let pending = prev.map((p, i) => ({
      ...first.slots[i],
      id: chosen.includes(p.id) ? p.id : null,
      subs: [],
    }));
    for (let p of pending)
      if (p.id === null) {
        let j = incoming.findIndex((id) =>
          first.slots[pending.indexOf(p)].subs.includes(id),
        );
        p.id = incoming.splice(Math.max(0, j), 1)[0];
      }
    for (let [i, p] of pending.entries())
      p.subs = first.slots[i].subs.filter((id) => !chosen.includes(id));
    s.slots = pending;
  }
  state.shiftIndex = 0;
  change();
}
export function plan(h) {
  let s = state.game.shifts[h],
    prev = state.game.shifts[h - 1]?.slots,
    ids = s.slots.map((p) => p.id);
  if (!prev) return "Starting lineup";
  let off = prev.filter((p) => !ids.includes(p.id)),
    on = s.slots.filter((p) => !prev.some((q) => q.id === p.id));
  let moves = s.slots.flatMap((p, i) =>
    prev.some(
      (q, j) =>
        q.id === p.id &&
        positionNumber(j, state.game.shifts[h - 1]) !== positionNumber(i, s),
    )
      ? [nameOf(p.id) + " → " + roleLabel(i, s)]
      : [],
  );
  return (
    [
      off.length ? "OFF · " + off.map((p) => nameOf(p.id)).join(", ") : "",
      on.length
        ? "ON · " +
          on
            .map((p) => nameOf(p.id) + " " + roleLabel(s.slots.indexOf(p), s))
            .join(", ")
        : "",
      ...moves,
    ]
      .filter(Boolean)
      .join("<br>") || "No changes"
  );
}
