import { renderRoster } from "./roles.js";
import { present, notes, editAvailability } from "./availability.js";
import { kickoffTime, scheduledDate, formatKickoff } from "./schedule.js";
import { gamesHome, complete, syncOpening, bindBench } from "./coaching.js";
import { gameDay } from "./gameDay.js";
import { hasDraft } from "./subPlan.js";
let day = false;
import {
  renderPlayingTime,
  resetPlayingTime,
  setRecommendedTargets,
} from "./playingTime.js";
import { setup, matrix } from "./subPlan.js";
import { clock, positionNumber, roleFor } from "./shared.js";
import {
  screens,
  statusText,
  popup,
  options,
  state,
  $,
  main,
  modal,
  esc,
  current,
  nameOf,
} from "./shared.js";
import { connect, change } from "./supabase.js";
import {
  home,
  pick,
  roster,
  benchOptions,
  addToGame,
} from "./teams.js?v=bench2";
import {
  systems,
  build,
  resetFormation,
  formation,
  carry,
  bind,
} from "./lineup.js?v=smart1";
import {
  newGame,
  details,
  removeGame,
  removeListedGame,
  openGame,
  formatGameTimestamp,
} from "./games.js?v=smart1";
import { kit, shirt } from "./jerseys.js";
import { minutes, plan } from "./substitutions.js?v=smart1";
export function theme(v) {
  document.body.classList.toggle("light", v);
  $("#theme").textContent = v ? "☾ Dark" : "☀ Light";
  localStorage.theme = v ? "light" : "dark";
}
theme(localStorage.theme === "light");
$("#theme").onclick = () => theme(!document.body.classList.contains("light"));
const density = $("#density");
function setDensity(value) {
  density.value = value === "comfortable" ? value : "compact";
  document.body.dataset.density = density.value;
}
setDensity(localStorage.getItem("matchboard.density"));
density.onchange = () => {
  setDensity(density.value);
  localStorage.setItem("matchboard.density", density.value);
  density.closest("details").open = false;
};
let planGame, teamView, lastTeam, lastGame;
function clearView(resetFilters = false) {
  teamView = null;
  if (resetFilters) resetPlayingTime();
}
function selectTeamView(tab) {
  teamView = tab;
  draw();
  window.scrollTo(0, 0);
}
function openHistoryGame(i) {
  const game = state.team.games[i];
  if (!game) return;
  clearView();
  if (game === state.game) {
    day = false;
    planGame = null;
    state.shiftIndex = 0;
    draw();
  } // Resume the same shift and view.
  else {
    planGame = null;
    openGame(i);
  }
  window.scrollTo(0, 0);
}
const teamTrashIcon = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>';
let teamDeleteNotice;
function deleteTeam() {
  const team = state.team;
  if (!team || state.busy || modal.open || !state.teams.includes(team)) return;
  const account = state.username;
  const count = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
  const oldLabel = modal.getAttribute("aria-labelledby");
  modal.innerHTML = `<div class="delete-confirm team-delete-confirm">
    <div class="delete-heading"><span class="delete-icon">${teamTrashIcon}</span><h2 id="delete-team-title">Delete team</h2><button type="button" id="deleteClose" aria-label="Close">×</button></div>
    <p class="delete-question">Are you sure you want to delete this team?</p>
    <div class="delete-details"><strong>${esc(team.name)}</strong><small>${count(team.roster.length, "player", "players")} · ${count(team.games.length, "saved game", "saved games")}</small></div>
    <p class="delete-info">This will permanently delete the team, its roster, saved games, substitution plans and playing time history.</p>
    <p class="team-delete-warning">This action cannot be undone.</p>
    <div class="delete-actions"><button type="button" id="deleteCancel">Cancel</button><button type="button" id="deleteAccept">${teamTrashIcon} Delete team</button></div>
  </div>`;
  modal.setAttribute("aria-labelledby", "delete-team-title");
  const cleanup = () => {
    modal.removeEventListener("close", cleanup);
    if (oldLabel === null) modal.removeAttribute("aria-labelledby");
    else modal.setAttribute("aria-labelledby", oldLabel);
  };
  modal.addEventListener("close", cleanup);
  modal.showModal();
  const cancel = () => { cleanup(); modal.close(); };
  modal.querySelector("#deleteClose").onclick = cancel;
  modal.querySelector("#deleteCancel").onclick = cancel;
  modal.querySelector("#deleteAccept").onclick = () => {
    if (state.busy || state.team !== team || state.username !== account || !state.teams.includes(team)) { cancel(); return; }
    cancel();
    state.teams.splice(state.teams.indexOf(team), 1);
    state.shiftIndex = 0;
    screens.home();
    change(false);
    const feedback = $("#feedback");
    const message = `${team.name} deleted.`;
    clearTimeout(teamDeleteNotice);
    feedback.textContent = message;
    teamDeleteNotice = setTimeout(() => { if (feedback.textContent === message) feedback.textContent = ""; }, 5000);
    window.scrollTo(0, 0);
  };
  modal.querySelector("#deleteCancel").focus();
}
function teamNavigation(tab) {
  $("#teamPicker").innerHTML = menu(esc(state.team.name), [
    ["teams", "Switch teams"],
    ["kit", "Customize jerseys"],
    ["deleteTeam", "Delete team"],
  ]);
  return `<div class="team-tabs" role="navigation" aria-label="Team navigation">
      ${[
        ["games", "Games"],
        ["playingTime", "Playing time"],
        ["rosterView", "Roster"],
      ]
        .map(
          ([action, label]) =>
            `<button type="button" data-action="${action}" aria-pressed="${tab === action}"${tab === action ? ' aria-current="page"' : ""}>${label}</button>`,
        )
        .join("")}
    </div>`;
}
function menu(title, items) {
  return `<details class="menu"><summary>${title}</summary><div>${items
    .map(([action, text]) => `<button type="button" data-action="${action}">${action === "deleteTeam" ? `<span aria-hidden="true">${teamTrashIcon}</span> ` : ""}${text}</button>`)
    .join("")}</div></details>`;
}
function timeline(game) {
  return (game.halves === 1 ? ["Full game"] : ["First half", "Second half"])
    .map((label, half) => {
      const shifts = game.shifts
        .map((x, i) =>
          Number(game.halves !== 1 && x.start >= game.total / 2) === half
            ? `<button class="${i === state.shiftIndex ? "on" : ""}" aria-pressed="${i === state.shiftIndex}" data-action="shift" data-index="${i}">${clock(x.start)}–${clock(x.end)}</button>`
            : "",
        )
        .join("");
      return shifts ? `<div><small>${label}</small>${shifts}</div>` : "";
    })
    .join("");
}
function gameDate(game) {
  const date = new Date(game.date + "T12:00:00");
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : game.date;
}
function gameRow(game, i) {
  const stamp = new Date(game.updatedAt || game.createdAt || "");
  const updated = Number.isFinite(stamp.getTime())
    ? stamp.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Time unavailable";
  const title = game.opp || "No opponent";
  const time = formatKickoff(game);
  const name = gameDate(game) + " · " + (time || "Time TBD") + " · " + title;
  return `<div class="game-list-row">
    <button class="game-card" data-action="openGame" data-index="${i}">
      <span class="game-date">${esc(gameDate(game))}<small class="kickoff-time">${esc(time || "Time TBD")}</small></span>
      <strong class="game-opponent">${esc(title)}</strong>
      <span class="game-meta">${game.n}v${game.n} · ${game.total} min</span>
      <small class="game-edited">Updated ${esc(updated)}</small>
    </button>
    <button class="game-more" data-action="gameMenu" data-index="${i}" aria-label="Game options for ${esc(name)}" aria-haspopup="dialog">•••</button>
  </div>`;
}
function gameMenu(i) {
  const game = state.team.games[i];
  if (!game) return;
  const title = esc(game.opp || "Game options");
  const date = esc(
    gameDate(game) + " · " + (formatKickoff(game) || "Time TBD"),
  );
  popup(
    title,
    `<p>${date} · ${game.n}v${game.n} · ${game.total} min</p>
    <div class="game-actions">
      <button type="button" id="editListed">Edit game details</button>
      <button type="button" id="copyListed">Duplicate game</button>
      <details><summary>Full timestamps</summary>
        <p>Created ${esc(formatGameTimestamp(game.createdAt) || "time unavailable")}</p>
        <p>Last edited ${esc(formatGameTimestamp(game.updatedAt) || "time unavailable")}</p>
      </details>
      <button type="button" class="game-delete" data-action="removeListedGame" data-index="${i}">Delete game</button>
    </div>`,
    null,
  );
  $("#copyListed").onclick = () => {
    modal.close();
    newGame(game);
  };
  $("#editListed").onclick = () => {
    modal.close();
    popup(
      "Edit game details",
      `<label>Game date<input required type="date" name="date" value="${esc(game.date)}"></label>
      <label>Start time · optional<input type="time" name="startTime" value="${esc(kickoffTime(game.startTime))}"></label>
      <label>Opponent · optional<input name="opp" maxlength="80" value="${esc(game.opp)}"></label>`,
      "Apply changes",
      (data) => {
        game.date = data.date;
        game.startTime = kickoffTime(data.startTime);
        game.opp = data.opp.trim();
        game.updatedAt = new Date().toISOString();
        change(false);
      },
    );
  };
}
export function draw() {
  if (!state.team) { screens.home(); return; }
  if (lastTeam !== state.team || lastGame !== state.game) {
    day = false;
    clearView(true);
    lastTeam = state.team;
    lastGame = state.game;
  }
  if (planGame !== state.game) planGame = null;
  $("#crumbs").innerHTML = teamNavigation(teamView || "games");
  main.innerHTML = "";
  if (teamView === "rosterView") {
    renderRoster();
    return;
  }
  if (teamView === "playingTime") {
    renderPlayingTime({
      openGame: openHistoryGame,
      newGame: () => newGame(),
      applyTargets: (game, rows) => {
        clearView(true);
        planGame = null;
        setRecommendedTargets(game, rows);
        state.shiftIndex = 0;
        change();
        if (!complete(game))
          return alert("Targets retained. Fill open positions first.");
        setup();
        if ($("#rememberRoles")) $("#rememberRoles").checked = false;
      },
    });
    return;
  }
  if (!state.game || teamView === "games") {
    main.innerHTML = gamesHome(state.team, gameRow);
    if (state.game?.live && !state.game.live.done)
      main.querySelector(".upnext")?.classList.add("inProgress");
    return;
  }
  $("#crumbs").innerHTML = "";
  if (day) state.shiftIndex = state.game.live?.index || 0;
  else if (state.game.unplanned) state.shiftIndex = 0;
  let s = current(),
    a = day && state.game.live ? state.game.live.current.slots : s.slots;
  const g = state.game;
  main.innerHTML = `<div class="row heading"><button data-action=games>‹ Games</button><div><h2>${g.opp ? "vs " + esc(g.opp) : "Game plan"}</h2>
    <small>${esc(scheduledDate(g))} · ${g.n}v${g.n} · ${g.total} min · ${g.names.filter((_, i) => present(g, i, g.shifts[0])).length} at kickoff</small></div>
    ${menu("•••", [
      ["newGame", "+ New game"],
      ["details", "Edit game details"],
      ["playingTime", "Playing time"],
      ["rosterView", "Roster"],
      ["roster", "Edit team roster"],
      ["kit", "Customize jerseys"],
      ["duplicate", "Duplicate game"],
      ["print", "Print"],
      ["removeGame", "Delete game"],
    ])}</div>
    <div class="row views"><button aria-pressed="${!planGame && !day}" data-action="lineup">${g.unplanned ? "Starting lineup" : "Lineups"}</button>
    <button aria-pressed="${!!planGame}" data-action="subTab">Sub plan${hasDraft() ? " · Draft" : ""}</button>
    <button aria-pressed="${day}" data-action="day">Game day</button></div>`;
  main
    .querySelector(".heading summary")
    .setAttribute("aria-label", "Game options");
  if (planGame) {
    main.insertAdjacentHTML(
      "beforeend",
      `<div class="row planbar"><button data-action=rotate>${g.unplanned ? "Build sub plan" : "Build new sub plan"}</button></div>`,
    );
    if (!modal.open) modal.replaceChildren();
    const grid = document.createElement("section");
    grid.className = "planner inline-plan";
    main.append(grid);
    matrix(null, undefined, grid);
    return;
  }
  const ready = complete(g);
  main.insertAdjacentHTML(
    "beforeend",
    `<nav aria-label="Shifts" ${g.unplanned || day ? "hidden" : ""}>${timeline(g)}</nav>
    <div class=layout><div><div class="row fieldbar"><b>${!g.unplanned && !day ? "Shift " + (state.shiftIndex + 1) : "Starters"} · ${a.filter((p) => p.id >= 0).length}/${g.n}</b>
    <label>Formation <select aria-label="Formation" data-formation>${options([...systems[g.n], "Custom"], s.f)}</select></label>
    ${menu("Shift actions", [
      ["resetFormation", "Reset formation"],
      ["carry", "Copy to later shifts"],
    ])}</div>` +
      '<div id=pitch><svg class=lines viewBox="0 0 600 600" preserveAspectRatio="none" fill="none" stroke="#a2f9db52" stroke-width="1.6"><rect x="1" y="1" width="598" height="598"/><path d="M1 300H599M153 1V101H447V1M153 599V499H447V599M226 1V36H374V1M226 599V564H374V599"/><circle cx="300" cy="300" r="66"/><circle cx="300" cy="300" r="3" fill="#ffffff88"/></svg>' +
      a
        .map(
          (p, i) =>
            '<button data-i="' +
            i +
            '" style="left:' +
            p.x +
            "%;top:" +
            p.y +
            '%" class="player ' +
            (state.team.kit.view === "Card" ? "card" : "") +
            '">' +
            shirt(i) +
            '<span class="role" title="' +
            esc(roleFor(positionNumber(i))) +
            '">' +
            esc(roleFor(positionNumber(i))) +
            "</span>" +
            "<span>" +
            (p.id < 0 ? "Open" : nameOf(p.id)) +
            "</span><small>" +
            (p.subs.length ? "↳ " + p.subs.map(nameOf).join(" · ") : "&nbsp;") +
            "</small></button>",
        )
        .join("") +
      '</div><p id=hint>Drag to position · Tap to swap or assign backups</p></div><aside><section><button class="editRoster" data-action="editAvailability">Edit availability</button><h3>Bench · ' +
      (g.names.filter((_, i) => present(g, i, s)).length -
        a.filter((p) => p.id >= 0).length) +
      "</h3>" +
      state.game.names
        .flatMap((x, j) =>
          !present(g, j, s) || a.some((p) => p.id === j)
            ? []
            : [`<button data-bench="${j}">${esc(x)}</button>`],
        )
        .join("") +
      notes(g) +
      benchOptions() +
      `<div class=nextStep>${!ready ? "<p>Tap a jersey or drag a bench player to fill every open position.</p>" : g.unplanned ? "<small>Generate a plan to see projected minutes.</small>" : ""}
    <button class="primary wide" data-action=subTab>${hasDraft() ? "Review draft" : g.unplanned ? "Build sub plan →" : "Review sub plan →"}</button>
    </div></section>` +
      (g.unplanned
        ? "<section><button data-action=playingTime>Playing time history</button></section>"
        : "<section><h3>Planned minutes</h3>" +
          minutes()
            .map(
              (v, i) =>
                "<div class=stat><span>" +
                nameOf(i) +
                '</span><progress max="' +
                ((g.windows?.["@" + g.names[i]]?.[1] ?? g.total) -
                  (g.windows?.["@" + g.names[i]]?.[0] ?? 0)) +
                '" value="' +
                v +
                '"></progress><b>' +
                clock(v) +
                "</b></div>",
            )
            .join("") +
          '<button class="wide pt-history-link" data-action="playingTime">View playing time history</button></section><section><h3>Sub plan</h3>' +
          state.game.shifts
            .map(
              (x, i) =>
                "<p><b>" + clock(x.start) + "</b> &nbsp; " + plan(i) + "</p>",
            )
            .join("") +
          "</section>") +
      "</aside></div>",
  );
  if (day) {
    gameDay();
    return;
  }
  if (!ready) main.querySelector(".nextStep button").disabled = true;
  bindBench();
  let nav = $("nav");
  if (!nav.hidden && $("nav .on"))
    nav.scrollLeft =
      $("nav .on").offsetLeft - nav.offsetLeft - nav.clientWidth / 2 + 45;
  document.querySelectorAll(".player").forEach(bind);
}
export function sample() {

  let n =
    "Sofia Grace Maya Ivy Nora Lucy Lily Ella Ava Mia Ruby Kate Zoey Quinn".split(
      " ",
    );
  state.team = {
    name: "TFA U11 Girls",
    roster: n,
    kit: {
      base: "#1545ab",
      trim: "#ffffff",
      style: "Sash",
      view: "Jersey",
    },
    games: [],
  };
  state.teams.push(state.team);
  state.game = build("2027-01-16", "Lakota", 9, 60, 7.5, n);
  state.team.games = [state.game];
  const roles = [1, 4, 5, 2, 6, 3, 10, 8, 9, 9, 2, 6, 10, 4];
  const second = [4, 6, 0, 8, 4, 0, 9, 6, 10, 3, 4, 8, 8, 6];
  state.team.profiles = Object.fromEntries(
    n.map((name, i) => [
      "9:" + name,
      { main: roles[i], alt: second[i], gk: i === 0 || i === 1 },
    ]),
  );
  state.game.unplanned = true;
  state.game.settings = { firstGK: 0, secondGK: 1 };
  state.game.trials = { "9:Nora": 10 };
  for (let s of state.game.shifts)
    [8, 3, 5, 7].forEach((i, j) => (s.slots[i].subs = [9 + j]));
  clearView(true);
  home();
  state.team = state.teams.at(-1);
  openGame(0);
  change(false);
}
Object.assign(screens, {
  syncOpening,
  draw,
  home: () => {
    clearView(true);
    planGame = null;
    lastTeam = lastGame = null;
    home();
  },
});
connect();

const actions = {
  deleteTeam,
  editAvailability,
  gameMenu,
  kickoff: (i) => {
    openHistoryGame(i);
    actions.day();
  },
  day: () => {
    if (
      hasDraft() &&
      !confirm("Game Day uses applied shifts. Continue without the draft?")
    )
      return;
    if (!complete(state.game))
      return alert("Finish selecting your starters first.");
    clearView();
    day = true;
    planGame = null;
    draw();
    window.scrollTo(0, 0);
  },
  subTab: () => {
    if (state.game.unplanned && !hasDraft()) actions.rotate();
    else actions.matrix();
  },
  addToGame,
  close: () => {
    const form = modal.querySelector("#profiles");
    if (form?.dataset.edited && !form.querySelector("[value=save]").disabled)
      form.requestSubmit(form.querySelector("[value=save]"));
    else modal.close();
  },
  sample,

  pick: (i) => {
    clearView(true);
    planGame = null;
    pick(i);
    window.scrollTo(0, 0);
  },
  playingTime: () => {
    if (day && state.game?.live?.done) resetPlayingTime();
    selectTeamView("playingTime");
  },
  rosterView: () => selectTeamView("rosterView"),
  resumeGame: () => {
    clearView();
    draw();
    window.scrollTo(0, 0);
  },
  newTeam: () => roster(true),
  roster: () => state.game ? roster() : selectTeamView("rosterView"),
  removeGame,
  removeListedGame,
  teams: () => {
    screens.home();
    window.scrollTo(0, 0);
  },
  kit,
  games: () => selectTeamView("games"),
  newGame: () => newGame(),
  openGame: openHistoryGame,
  details,
  duplicate: () => newGame(state.game),
  shift: (index) => {
    if (state.game.unplanned || !state.game.shifts[index]) return;
    state.shiftIndex = index;
    draw();
  },
  resetFormation,
  lineup: () => {
    day = false;
    state.shiftIndex = 0;
    clearView();
    planGame = null;
    draw();
  },
  rotate: () => {
    if (!state.game) return;
    if (!complete(state.game)) return alert("Fill the open positions first.");
    if (teamView || day) actions.lineup();
    setup();
  },
  matrix: () => {
    if (!complete(state.game)) return alert("Fill open positions first.");
    day = false;
    clearView();
    planGame = state.game;
    draw();
    window.scrollTo(0, 0);
  },
  carry: () => {
    if (complete(state.game)) carry();
    else alert("Select all starters first.");
  },
  print: () => window.print(),
};
document.addEventListener("click", (event) => {
  document.querySelectorAll(".menu[open]").forEach((el) => {
    if (!el.contains(event.target) || event.target.closest("button"))
      el.open = false;
  });
  const button = event.target.closest("button[data-action]");
  if (button) actions[button.dataset.action](Number(button.dataset.index));
});
document.addEventListener("change", (event) => {
  if (event.target.matches("[data-formation]")) formation(event.target.value);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape")
    document.querySelectorAll(".menu[open]").forEach((el) => {
      el.open = false;
      el.querySelector("summary").focus();
    });
});
screens.grid = actions.matrix;
