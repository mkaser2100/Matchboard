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
const playerKey = (name) => name.trim().toLowerCase();

// Game player IDs index into names, rather than identifying a player globally.
// Compact the list only after remapping every reference in the current plan.
export function reconcileGameRoster(game, names, additions, canRemove) {
  const wanted = new Set(names.map(playerKey));
  const old = game.names;
  const next = [];
  const ids = old.map((name) => {
    if (canRemove && !wanted.has(playerKey(name))) return -1;
    return next.push(name) - 1;
  });
  const remap = (id) => ids[id] ?? -1;
  const remapList = (list) => [
    ...new Set((list || []).map(remap).filter((id) => id >= 0)),
  ];
  const removed = old.filter((_, i) => ids[i] < 0);

  if (removed.length) {
    let openPosition = false;
    for (const shift of game.shifts) {
      let removedStarter = false;
      for (const slot of shift.slots) {
        if (slot.id >= 0 && remap(slot.id) < 0) removedStarter = true;
        slot.id = remap(slot.id);
        slot.subs = remapList(slot.subs);
      }
      if (shift.locks) shift.locks = remapList(shift.locks);
      if (removedStarter) {
        openPosition = true;
        // A full-shift lock cannot be kept when one of its assignments is gone.
        if (shift.locked) shift.locked = false;
      }
    }
    if (openPosition) {
      // A partially filled plan is not ready for kickoff. Preserve the other
      // shifts while the coach replaces the missing player and rebuilds.
      if (!game.unplanned) game.rosterNeedsReplan = true;
      game.unplanned = true;
      state.shiftIndex = 0;
      state.fieldShifts = false;
    }
    for (const name of removed) {
      const key = game.n + ":" + name;
      if (game.profiles) delete game.profiles[key];
      if (game.trials) delete game.trials[key];
    }
    const settings = game.settings;
    if (settings) {
      for (const key of ["firstGK", "secondGK"]) {
        const relief = key + "Relief";
        if (settings[key] !== undefined) settings[key] = remap(settings[key]);
        if (settings[relief] !== undefined) {
          settings[relief] = settings[key] >= 0 ? remap(settings[relief]) : -1;
          if (settings[relief] < 0) delete settings[key + "At"];
        }
      }
    }
  }

  const addedKeys = new Set(next.map(playerKey));
  for (const name of additions) {
    const key = playerKey(name);
    if (!addedKeys.has(key)) {
      next.push(name);
      addedKeys.add(key);
    }
  }
  if (!removed.length && next.length === old.length) return false;
  game.names = next;
  if (game.out)
    game.out = game.out.filter(
      (x) => !next.includes(x) && wanted.has(playerKey(x)),
    );
  for (const name of removed) if (game.windows) delete game.windows["@" + name];

  game.updatedAt = new Date().toISOString();
  return true;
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
  // A game that's already kicked off or has recorded minutes keeps its roster
  // snapshot. In particular, never reindex its actual minutes or live log.
  const canRemove =
    !!game && !game.live && !Array.isArray(game.playingTime?.actual);
  const choices = new Map();
  const parse = (text) =>
    text
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  const key = playerKey;
  const previous = new Set(t.roster.map(key));
  const included = new Set(game?.names.map(key) ?? []);
  const gameLabel = game
    ? (game.opp ? "vs " + game.opp + " · " : "") + game.date
    : "";
  popup(
    fresh ? "New team" : "Team roster",
    '<label>Team name<input required maxlength=80 name=name value="' +
      esc(t.name) +
      '"></label><label>Players · one unique name per line<textarea required rows=10 name=players>' +
      esc(t.roster.join("\n")) +
      "</textarea></label>" +
      (game
        ? '<div id="gameRemovals" aria-live="polite"></div><div id="gameAdditions"></div><p><small>' +
          (canRemove
            ? "Removing a name also removes that player from this game (" +
              esc(gameLabel) +
              "). Select any missing players to add them. Other games stay unchanged."
            : "Players removed from the team remain in this started or recorded game to protect its history. Other saved games stay unchanged.") +
          "</small></p>"
        : "<p><small>To update the available players for a game, open it and select Edit roster. Other saved games stay unchanged.</small></p>"),
    fresh ? "Create team" : "Apply roster",
    (d) => {
      let names = d.players
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      if (
        !names.length ||
        !d.name.trim() ||
        new Set(names.map(key)).size !== names.length
      ) {
        alert("Enter a team and unique player names.");
        return false;
      }
      if (game) {
        const additions = names.filter((name) => {
          const id = key(name);
          return !included.has(id) && (choices.get(id) ?? !previous.has(id));
        });
        reconcileGameRoster(game, names, additions, canRemove);
      }
      t.name = d.name.trim();
      t.roster = names;
      if (game?.roleSnapshot)
        for (const name of game.names) attachProfile(game, name);
      if (fresh) {
        state.teams.push(t);
        state.team = t;
        state.game = null;
      }
      // Reconciliation already updated all relevant shifts and the timestamp.
      // Do not run syncOpening: this would overwrite other saved assignments.
      change(false);
    },
  );

  if (!game) return;
  const input = $("dialog textarea");
  const panel = $("#gameAdditions");
  const removalsPanel = $("#gameRemovals");
  function refresh() {
    panel.replaceChildren();
    removalsPanel.replaceChildren();
    const listed = parse(input.value);
    if (canRemove) {
      const wanted = new Set(listed.map(key));
      const removedIds = game.names.flatMap((name, i) =>
        wanted.has(key(name)) ? [] : [i],
      );
      if (removedIds.length) {
        const note = document.createElement("p");
        const assigned = game.shifts.some((s) =>
          s.slots.some((p) => removedIds.includes(p.id)),
        );
        note.textContent =
          "Remove from this game: " +
          removedIds.map((id) => game.names[id]).join(", ") +
          "." +
          (assigned
            ? " Assigned positions will become open. Review and rebuild the sub plan before kickoff."
            : " Their backups and player selections will also be cleared.") +
          (game.settings?.mode === "Custom"
            ? " Review custom minute targets after the roster change."
            : "");
        removalsPanel.append(note);
      }
    }
    const seen = new Set(included);
    for (const name of listed) {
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
      missingFromGame(name) && !state.game.out?.includes(name)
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
  attachProfile(state.game, name);
  if (state.game.out) state.game.out = state.game.out.filter((x) => x !== name);
  change();
}

function attachProfile(g, name) {
  const key = g.n + ":" + name,
    profile = state.team.profiles?.[key];
  if (!profile || g.profiles?.[key]) return;
  const { main, alt, alt2, gk, dev } = profile;
  g.profiles ??= {};
  g.trials ??= {};
  g.profiles[key] = { main, alt, alt2, gk };
  g.trials[key] = dev || 0;
}
