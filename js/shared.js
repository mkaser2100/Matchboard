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
  $("#status").textContent = v;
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

// Position labels belong to the game, independent of roster IDs and shifts.
export function positionNumber(index) {
  const game = state.game;
  const value = game.positionNumbers?.[index];
  if (Number.isInteger(value) && value >= 1 && value <= 99) return value;
  return Number(game.n) === 9 && index === 6 ? 10 : index + 1;
}

// Custom names follow the position number through swaps and rotations.
export function roleFor(number) {
  const standard = [
    "",
    "Goalkeeper",
    "Right Back",
    "Left Back",
    "Center Back",
    "Center Back",
    "Defensive Midfielder",
    "Right Winger",
    "Central Midfielder",
    "Striker",
    "Attacking Midfielder",
    "Left Winger",
  ];
  const nine = { 2: "Left Wing", 3: "Right Wing" };
  return (
    state.game.positionNames?.[number] ||
    (Number(state.game.n) === 9 && nine[number]) ||
    standard[number] ||
    "Position " + number
  );
}
export function roleLabel(index) {
  const n = positionNumber(index);
  return "#" + n + " · " + esc(roleFor(n));
}
