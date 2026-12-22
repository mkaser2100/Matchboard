import { screens, popup, state, $, main, esc } from "./shared.js";
import { change } from "./supabase.js";
export function home() {
  state.game = state.team = null;
  $("#save").hidden = !state.teams.length;
  main.innerHTML =
    "<section class=hero><h2>Which team?</h2>" +
    state.teams
      .map(
        (t, i) =>
          '<button class=wide data-action="pick" data-index="' +
          i +
          '">' +
          esc(t.name) +
          " · " +
          t.roster.length +
          " players</button>",
      )
      .join("") +
    '<button class=primary data-action="newTeam">+ New team</button> <button data-action="sample">Try sample team</button><p>Build a lineup freely. Sign in when you save or load teams.</p></section>';
}
export function pick(i) {
  state.team = state.teams[i];
  state.game = null;
  screens.draw();
}
export function roster(fresh = false) {
  let t = fresh
    ? {
        name: "",
        roster: [],
        kit: {
          style: "Solid",
          base: "#224ca8",
          trim: "#ffffff",
          view: "Jersey",
        },
        games: [],
        revision: 0,
      }
    : state.team;
  popup(
    fresh ? "New team" : "Team roster",
    '<label>Team name<input required maxlength=80 name=name value="' +
      esc(t.name) +
      '"></label><label>Players · one unique name per line<textarea required rows=10 name=players>' +
      esc(t.roster.join("\n")) +
      "</textarea></label><p>Saved games keep their original rosters.</p>",
    fresh ? "Create team" : "Apply roster",
    (d) => {
      let names = d.players
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      if (
        !names.length ||
        !d.name.trim() ||
        new Set(names).size !== names.length
      ) {
        alert("Enter a team and unique player names.");
        return false;
      }
      t.name = d.name.trim();
      t.roster = names;
      if (fresh) {
        state.teams.push(t);
        state.team = t;
        state.game = null;
      }
      change();
    },
  );
}
