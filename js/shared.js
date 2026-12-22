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
