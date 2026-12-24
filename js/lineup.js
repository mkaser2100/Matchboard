import { present, clean } from "./availability.js";
import { positionNumber, roleLabel, roleFor } from "./shared.js";
import {
  screens,
  popup,
  state,
  $,
  esc,
  copy,
  current,
  nameOf,
} from "./shared.js";
import { change } from "./supabase.js";
import { systems, positions } from "./formations.js";
export { systems };
export function build(
  date,
  opp,
  n,
  total,
  step,
  names,
  halves = 2,
  shiftCount = null,
) {
  halves = Number(halves) === 1 ? 1 : 2;
  if (
    !Number.isFinite(total) ||
    !Number.isFinite(step) ||
    total <= 0 ||
    step <= 0
  )
    throw Error("Invalid game duration or shift length");
  let f = systems[n][0],
    slots = positions(f).map((p, i) => ({ ...p, id: i, subs: [] }));
  let shifts = [];
  if (shiftCount !== null) {
    if (!Number.isInteger(shiftCount) || shiftCount < 1 || shiftCount > 12)
      throw Error("Invalid shift count");
    const count = halves * shiftCount;
    for (let i = 0; i < count; i++)
      shifts.push({
        start: (total * i) / count,
        end: (total * (i + 1)) / count,
        slots: copy(slots),
        f,
      });
  } else
    for (let h = 0; h < halves; h++)
      for (
        let start = (h * total) / halves;
        start < ((h + 1) * total) / halves;
        start += step
      )
        shifts.push({
          start,
          end: Math.min(((h + 1) * total) / halves, start + step),
          slots: copy(slots),
          f,
        });
  const createdAt = new Date().toISOString();
  return {
    date,
    opp,
    n,
    total,
    step,
    halves,
    ...(shiftCount === null ? {} : { shiftCount }),
    names: [...names],
    shifts,
    createdAt,
    updatedAt: createdAt,
  };
}
export function edit(i) {
  let a = current().slots,
    p = a[i],
    bench = state.game.names
      .map((_, j) => j)
      .filter(
        (j) => present(state.game, j, current()) && !a.some((q) => q.id === j),
      );
  popup(
    roleLabel(i),
    '<label>Position number<input name="number" type="number" inputmode="numeric" required min="1" max="99" step="1" value="' +
      positionNumber(i) +
      '"></label><label>Position name<input name="role" maxlength="32" value="' +
      esc(roleFor(positionNumber(i))) +
      '"></label><small>Names follow the number. Applies to all shifts in this game. Choosing a number already in use swaps the two numbers.</small>' +
      "<label>On field · select to swap<select name=id required>" +
      (p.id < 0
        ? '<option value="" disabled selected>Choose player</option>'
        : "") +
      state.game.names
        .map((x, j) =>
          !present(state.game, j, current())
            ? ""
            : '<option value="' +
              j +
              '" ' +
              (j === p.id ? "selected" : "") +
              ">" +
              esc(x) +
              (bench.includes(j) ? " · bench" : "") +
              "</option>",
        )
        .join("") +
      "</select></label><h3>Backups</h3>" +
      bench
        .map(
          (j) =>
            '<label style="display:block"><input type=checkbox name=b' +
            j +
            " " +
            (p.subs.includes(j) ? "checked" : "") +
            "> " +
            nameOf(j) +
            "</label>",
        )
        .join("") +
      "<p>Backups can cover multiple positions. Only on-field players earn minutes.</p>",
    "Apply changes",
    (d) => {
      const next = Number(d.number);
      if (
        (next !== positionNumber(i) &&
          state.game.shifts.some((s) => s.locked || s.locks?.length)) ||
        (+d.id !== p.id &&
          (current().locked ||
            [p.id, +d.id].some((id) => current().locks?.includes(id))))
      ) {
        alert("Unlock affected assignments in Sub plan before editing.");
        return false;
      }
      if (next !== positionNumber(i)) {
        const oldNumber = positionNumber(i);
        for (const shift of state.game.shifts) {
          const source = shift.slots.findIndex(
            (_, j) => positionNumber(j, shift) === oldNumber,
          );
          if (source < 0) continue;
          const target = shift.slots.findIndex(
            (_, j) => positionNumber(j, shift) === next,
          );
          if (target >= 0) shift.slots[target].number = oldNumber;
          shift.slots[source].number = next;
        }
      }
      if (d.role.trim() && d.role.trim() !== roleFor(next)) {
        state.game.positionNames ??= {};
        state.game.positionNames[next] = d.role.trim();
      }
      let old = p.id,
        id = +d.id,
        other = a.find((q) => q.id === id);
      p.subs = bench.filter((j) => d["b" + j]);
      if (other) other.id = old;
      else for (let q of a) q.subs = q.subs.map((j) => (j === id ? old : j));
      p.id = id;
      if (old < 0) for (const q of a) q.subs = q.subs.filter((j) => j >= 0);
      change();
    },
  );
  const number = $("dialog [name=number]"),
    role = $("dialog [name=role]");
  number.oninput = () => {
    if (!number.validity.valid) return;
    role.value = roleFor(Number(number.value));
    $("dialog h2").textContent = "#" + number.value + " · " + role.value;
  };
  role.oninput = () => {
    $("dialog h2").textContent = "#" + number.value + " · " + role.value;
  };
}
export function formation(f, reset = false) {
  const s = current();
  if (s.locked || s.locks?.length) {
    alert("Unlock the shift in Sub plan before changing formation.");
    screens.draw();
    return;
  }
  if (f === "Custom") {
    s.baseFormation ??= s.f;
    s.f = f;
    change();
    return;
  }
  const old = s.slots.map((p, i) => ({ ...p, number: positionNumber(i) }));
  const next = positions(f);
  // Reserve shared roles before assigning unmatched players to open positions.
  const pool = old.filter((p) => !next.some((q) => q.number === p.number));
  s.slots = next.map((q, i) => {
    const p = reset
      ? old[i]
      : (old.find((p) => p.number === q.number) ?? pool.shift());
    return { ...p, ...q };
  });
  s.f = s.baseFormation = f;
  change();
}
export function resetFormation() {
  const s = current();
  const f =
    [s.f, s.baseFormation].find((x) => systems[state.game.n].includes(x)) ||
    systems[state.game.n][0];
  if (
    confirm(
      "Reset this shift to " +
        f +
        " spacing and numbers? Players and backups stay assigned to their slots.",
    )
  )
    formation(f, true);
}
export function carry() {
  if (
    confirm("Copy to later shifts? Shifts containing locks will be skipped.")
  ) {
    for (let s of state.game.shifts.slice(state.shiftIndex + 1)) {
      if (s.locked || s.locks?.length) continue;
      s.slots = copy(current().slots);
      clean(state.game, s);
      s.f = current().f;
      s.baseFormation = current().baseFormation;
    }
    // A locked shift containing an open position may have been skipped
    // after a player was removed. Do not allow kickoff with an incomplete plan.
    state.game.unplanned = state.game.shifts.some((s) =>
      s.slots.some((p) => p.id < 0),
    );
    change();
    if (state.game.unplanned)
      alert(
        "Some shifts still have open positions. Review locks and rebuild the sub plan before kickoff.",
      );
  }
}
export function bind(el) {
  let i = +el.dataset.i,
    p = current().slots[i];
  el.onclick = (e) => {
    if (!e.detail) edit(i);
  };
  el.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    if (current().locked || current().locks?.includes(p.id)) {
      alert("This assignment is locked. Unlock it in Sub plan.");
      return;
    }
    el.setPointerCapture(e.pointerId);
    let rect = $("#pitch").getBoundingClientRect(),
      moved = false,
      x,
      y;
    el.onpointermove = (v) => {
      let dx = v.clientX - e.clientX,
        dy = v.clientY - e.clientY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      el.classList.add("active");
      x = Math.max(11, Math.min(89, p.x + (100 * dx) / rect.width));
      y = Math.max(10, Math.min(90, p.y + (100 * dy) / rect.height));
      el.style.left = x + "%";
      el.style.top = y + "%";
    };
    el.onpointercancel = screens.draw;
    el.onpointerup = () => {
      el.onpointermove = null;
      if (!moved) return edit(i);
      Object.assign(p, { x, y });
      if (current().f !== "Custom") current().baseFormation = current().f;
      current().f = "Custom";
      change();
    };
  };
}
