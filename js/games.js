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
      if (template) {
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
export function removeGame() {
  if (!confirm("Delete this game and all shifts?")) return;
  state.team.games.splice(state.team.games.indexOf(state.game), 1);
  state.game = null;
  modal.close();
  change();
}
export function openGame(i) {
  state.game = state.team.games[i];
  state.shiftIndex = 0;
  screens.draw();
}
