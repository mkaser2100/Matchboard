import { role } from "./formations.js";
export const state = {
  teams: [],
  team: null,
  game: null,
  shiftIndex: 0,
  dirty: false,
  busy: false,
};
export const $ = (s) => document.querySelector(s),
  main = $("main"),
  modal = $("dialog"),
  esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;"),
  copy = structuredClone;
export function statusText(v) {
  $("#save").hidden = !/sync failed|local save failed/i.test(v);
  $("#status").textContent = v;
  $("#status").dataset.tone = /unsaved|failed|offline|conflict/i.test(v) ? "dirty" : "clean";
}
export function popup(title, html, ok, fn) {
  modal.innerHTML =
    '<form><div class=row><h2 style="margin-right:auto">' +
    title +
    '</h2><button type=button data-action="close" aria-label="Close">×</button></div>' +
    html +
    (ok ? "<button class=primary>" + ok + "</button>" : "") +
    "</form>";
  modal.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    let data = Object.fromEntries(new FormData(e.target));
    if (fn && fn(data) !== false) modal.close();
  };
  modal.showModal();
}
export function options(arr, val) {
  return arr
    .map(
      (x) =>
        "<option " + (x == val ? "selected" : "") + ">" + esc(x) + "</option>",
    )
    .join("");
}
export const current = () => state.game.shifts[state.shiftIndex],
  nameOf = (id) => esc(state.game.names[id]);

// Register navigation after startup so feature modules don't import the entry point.
export const screens = {};

// Older games only stored numbers at game level. Never rewrite them on load.
export function positionNumber(index, shift = current()) {
  const value =
    shift.slots[index].number ?? state.game.positionNumbers?.[index];
  if (Number.isInteger(value) && value >= 1 && value <= 99) return value;
  return Number(state.game.n) === 9 && index === 6 ? 10 : index + 1;
}
export function roleFor(n, shift = current()) {
  return (
    state.game.positionNames?.[n] || role(n, shift.baseFormation || shift.f)
  );
}
export function roleLabel(i, shift = current()) {
  const n = positionNumber(i, shift);
  return "#" + n + " · " + esc(roleFor(n, shift));
}

export function clock(minutes) {
  const seconds = Math.round(Math.abs(minutes) * 60);
  return (minutes < 0 ? "−" : "") + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
