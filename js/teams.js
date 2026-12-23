import { screens, popup, state, $, main, esc } from "./shared.js";
import { change } from "./supabase.js";
export function home() {
  state.game = state.team = null;
  $("#crumbs").replaceChildren();
  $("#teamPicker").replaceChildren();
  $("#save").hidden = !state.dirty;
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
  const game = fresh ? null : state.game;
  const choices = new Map();
  const parse = (text) =>
    text
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  const key = (name) => name.trim().toLowerCase();
  const previous = new Set(t.roster.map(key));
  const included = new Set(game?.names.map(key) ?? []);
  popup(
    fresh ? "New team" : "Team roster",
    '<label>Team name<input required maxlength=80 name=name value="' +
      esc(t.name) +
      '"></label><label>Players · one unique name per line<textarea required rows=10 name=players>' +
      esc(t.roster.join("\n")) +
      "</textarea></label>" +
      (game
        ? '<div id="gameAdditions"></div><small>Select any missing players above to include them in this game. You can also add them directly under Bench. Existing shifts and other games stay unchanged.</small>'
        : "<small>To add players to an existing game, open it and select Roster.</small>"),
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
      // Append only. Slot and backup IDs are indexes into this game’s names.
      const previousCount = game?.names.length;
      if (game) {
        for (const name of names) {
          const id = key(name);
          if (!included.has(id) && (choices.get(id) ?? !previous.has(id))) {
            game.names.push(name);
            included.add(id);
          }
        }
      }
      t.name = d.name.trim();
      t.roster = names;
      if (fresh) {
        state.teams.push(t);
        state.team = t;
        state.game = null;
      }
      change(!!game && game.names.length !== previousCount);
    },
  );

  if (!game) return;
  const input = $("dialog textarea");
  const panel = $("#gameAdditions");
  function refresh() {
    panel.replaceChildren();
    const seen = new Set(included);
    for (const name of parse(input.value)) {
      const id = key(name);
      if (seen.has(id)) continue;
      seen.add(id);
      if (!panel.childElementCount) {
        const title = document.createElement("h3");
        title.textContent = "Add to this game";
        panel.append(title);
      }
      const label = document.createElement("label");
      label.style.display = "block";
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = choices.get(id) ?? !previous.has(id);
      check.onchange = () => choices.set(id, check.checked);
      label.append(check, " " + name);
      panel.append(label);
    }
  }
  input.oninput = refresh;
  refresh();
}

// Keep absences explicit. Only append to preserve all existing player indexes.
function missingFromGame(name) {
  return !state.game.names.some(
    (n) => n.trim().toLowerCase() === name.trim().toLowerCase(),
  );
}
export function benchOptions() {
  const buttons = state.team.roster
    .map((name, index) =>
      missingFromGame(name)
        ? '<button class="wide" data-action="addToGame" data-index="' +
          index +
          '">+ Add ' +
          esc(name) +
          "</button>"
        : "",
    )
    .join("");
  return buttons
    ? "<div><p>On the team but missing from this game</p>" + buttons + "</div>"
    : "";
}
export function addToGame(index) {
  const name = state.team.roster[index];
  if (!name || !state.game || !missingFromGame(name)) return;
  state.game.names.push(name);
  change();
}
