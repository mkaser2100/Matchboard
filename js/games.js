import { screens, copy, popup, options, state, modal, esc } from "./shared.js";
import { change } from "./supabase.js";
import { build } from "./lineup.js";
export function newGame(template) {
  let now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  popup(
    template ? "Copy game" : "New game",
    '<label>Game date<input required type=date name=date value="' +
      now.toISOString().slice(0, 10) +
      '"></label><label>Opponent · optional<input name=opp maxlength=80></label>' +
      (template
        ? ""
        : "<label>Players per side<select name=n>" +
          options([5, 7, 9, 11], 9) +
          "</select></label><div class=row><label>Game minutes<input type=number name=total required min=1 max=180 value=60></label><label>Shift minutes<input type=number name=step required min=1 max=180 step=.5 value=7.5></label></div><p>Exclude halftime. A shorter final shift is added if needed.</p><details><summary>Available players</summary>" +
          state.team.roster
            .map(
              (x, i) =>
                '<label style="display:block"><input checked type=checkbox name=p' +
                i +
                "> " +
                esc(x) +
                "</label>",
            )
            .join("") +
          "</details>"),
    "Create lineup",
    (d) => {
      let names = state.team.roster.filter((x, i) => d["p" + i]);
      if (!template && (names.length < +d.n || +d.step > +d.total)) {
        alert(
          "Select enough players for the format and a shift no longer than the game.",
        );
        return false;
      }
      state.game = template
        ? { ...copy(template), date: d.date, opp: d.opp }
        : build(d.date, d.opp.trim(), +d.n, +d.total, +d.step, names);
      if (!template)
        state.game.settings = {
          ...state.team.rotationPreferences?.[state.game.n],
        };
      if (template) {
        state.game.createdAt = state.game.updatedAt = new Date().toISOString();
        delete state.game.trials;
        for (const s of state.game.shifts) {
          delete s.locked;
          delete s.locks;
        }
      }
      state.team.games.unshift(state.game);
      state.shiftIndex = 0;
      change();
    },
  );
}
export function details() {
  popup(
    "Game details",
    '<label>Date<input type=date required name=date value="' +
      state.game.date +
      '"></label><label>Opponent · optional<input name=opp maxlength=80 value="' +
      esc(state.game.opp) +
      '"></label><button type=button data-action="removeGame">Delete game</button> ',
    "Save",
    (d) => {
      state.game.date = d.date;
      state.game.opp = d.opp.trim();
      change();
    },
  );
}
// Store UTC timestamps and show them in the coach's local time zone.
export function formatGameTimestamp(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(date);
}
export function gameRecency(game) {
  const value = Date.parse(game.updatedAt || game.createdAt || "");
  return Number.isFinite(value) ? value : -Infinity;
}
export function removeGame() {
  removeListedGame(state.team?.games.indexOf(state.game));
}
export function removeListedGame(index) {
  const game = state.team?.games[index];
  if (!game) return;
  const timestamp = formatGameTimestamp(game.updatedAt || game.createdAt);
  const description =
    game.date +
    (game.opp ? " vs " + game.opp : "") +
    " · " +
    game.n +
    "v" +
    game.n +
    " · " +
    game.total +
    " min" +
    "\n" +
    (timestamp
      ? "Last edited " + timestamp
      : "Saved list position " + (index + 1));
  if (
    !confirm(
      "Delete this game and all its shifts?\n\n" +
        description +
        "\n\nClick Save afterward to remove it from your saved account.",
    )
  )
    return;
  state.team.games.splice(index, 1);
  if (state.game === game) {
    state.game = null;
    state.shiftIndex = 0;
  }
  if (modal.open) modal.close();
  change(false);
}
export function openGame(i) {
  state.game = state.team.games[i];
  state.shiftIndex = 0;
  screens.draw();
}
