import { positionNumber, roleLabel } from "./shared.js";
import { state, nameOf } from "./shared.js";

export function minutes(shifts = state.game.shifts) {
  let a = state.game.names.map(() => 0);
  for (let s of shifts) for (let p of s.slots) a[p.id] += s.end - s.start;
  return a;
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
