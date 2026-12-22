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
export const systems = {
  5: ["1-2-1", "2-2", "3-1"],
  7: ["2-3-1", "3-2-1", "2-2-2"],
  9: ["2-3-2-1", "3-3-2", "3-2-3"],
  11: ["4-3-3", "4-4-2", "4-2-3-1"],
};
export function positions(f) {
  let rows = [1, ...f.split("-").map(Number)],
    out = [];
  rows.forEach((n, i) => {
    for (let j = 0; j < n; j++)
      out.push({
        x: 50 + (j - (n - 1) / 2) * Math.min(33, 78 / Math.max(1, n - 1)),
        y: 89 - (79 * i) / (rows.length - 1),
      });
  });
  return out;
}
export function build(date, opp, n, total, step, names) {
  let f = systems[n][0],
    slots = positions(f).map((p, i) => ({ ...p, id: i, subs: [] }));
  let shifts = [];
  for (let start = 0; start < total; start += step)
    shifts.push({
      start,
      end: Math.min(total, start + step),
      slots: copy(slots),
      f,
    });
  return { date, opp, n, total, step, names: [...names], shifts };
}
export function edit(i) {
  let a = current().slots,
    p = a[i],
    bench = state.game.names
      .map((_, j) => j)
      .filter((j) => !a.some((q) => q.id === j));
  popup(
    roleLabel(i),
    '<label>Position number<input name="number" type="number" inputmode="numeric" required min="1" max="99" step="1" value="' +
      positionNumber(i) +
      '"></label><label>Position name<input name="role" maxlength="32" value="' +
      esc(roleFor(positionNumber(i))) +
      '"></label><small>Names follow the number. Applies to all shifts in this game. Choosing a number already in use swaps the two numbers.</small>' +
      "<label>On field · select to swap<select name=id>" +
      state.game.names
        .map(
          (x, j) =>
            '<option value="' +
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
      if (next !== positionNumber(i)) {
        const numbers = a.map((_, j) => positionNumber(j));
        const otherIndex = numbers.indexOf(next);
        if (otherIndex !== -1) numbers[otherIndex] = numbers[i];
        numbers[i] = next;
        state.game.positionNumbers = numbers;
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
export function formation(f) {
  let s = current();
  s.f = f;
  if (f !== "Custom")
    positions(f).forEach((p, i) => Object.assign(s.slots[i], p));
  change();
}
export function carry() {
  if (confirm("Replace all later shifts with this lineup?")) {
    for (let s of state.game.shifts.slice(state.shiftIndex + 1)) {
      s.slots = copy(current().slots);
      s.f = current().f;
    }
    change();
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
      current().f = "Custom";
      change();
    };
  };
}
