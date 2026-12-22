import { setup, matrix } from "./subPlan.js";
import { positionNumber, roleFor } from "./shared.js";
import {
  screens,
  statusText,
  options,
  state,
  $,
  main,
  modal,
  esc,
  current,
  nameOf,
} from "./shared.js";
import { connect } from "./supabase.js";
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
  gameRecency,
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
export function draw() {
  main.innerHTML =
    '<div class=row><button data-action="teams">‹ Teams</button><b style="margin-right:auto">' +
    esc(state.team.name) +
    '</b><button data-action="roster">Roster · ' +
    state.team.roster.length +
    '</button><button data-action="kit">Team look</button><button data-action="games">Games</button><button class=primary data-action="newGame">+ Game</button></div>';
  if (!state.game) {
    main.innerHTML +=
      "<section class=hero><h2>Game plans</h2>" +
      (state.team.games.length
        ? state.team.games
            .map((x, i) => [x, i])
            .sort(
              ([a, ai], [b, bi]) =>
                b.date.localeCompare(a.date) ||
                gameRecency(b) - gameRecency(a) ||
                ai - bi,
            )
            .map(([x, i]) => {
              const created = formatGameTimestamp(x.createdAt);
              const updated = formatGameTimestamp(x.updatedAt);
              const title =
                esc(x.date) +
                (x.opp ? " · vs " + esc(x.opp) : "") +
                " · " +
                x.n +
                "v" +
                x.n +
                " · " +
                x.total +
                " min";
              const legacy = !created
                ? " · Saved list position " + (i + 1)
                : "";
              return (
                '<div class="game-list-row"><button class="wide game-card" data-action="openGame" data-index="' +
                i +
                '"><span class="game-card-title">' +
                title +
                "</span><small>Created " +
                esc(created || "— unavailable") +
                esc(legacy) +
                "</small><small>Last edited " +
                esc(updated || "— unavailable") +
                '</small></button><button class="game-delete" data-action="removeListedGame" data-index="' +
                i +
                '" aria-label="Delete game plan ' +
                (i + 1) +
                '">Delete</button></div>'
              );
            })
            .join("") +
          '<small class="game-list-note">Same game date: most recently edited first. Plans without timestamps keep their original order.</small>'
        : '<p>Your roster is ready. Set a date and shift length to get started.</p><button class=primary data-action="newGame">Plan first game</button>') +
      "</section>";
    return;
  }
  let s = current(),
    a = s.slots;
  main.innerHTML +=
    '<div style="margin-top:20px" class=row><h2 style="margin:0 auto 0 0">' +
    (state.game.opp ? "vs " + esc(state.game.opp) : "Game plan") +
    "</h2><small>" +
    state.game.date +
    " · " +
    state.game.n +
    "v" +
    state.game.n +
    " · " +
    state.game.total +
    " min</small><select aria-label=Formation data-formation>" +
    options([...systems[state.game.n], "Custom"], s.f) +
    '</select><button data-action="resetFormation">Reset formation</button><button data-action="details">Edit</button><button data-action="duplicate">Duplicate</button></div><nav>' +
    state.game.shifts
      .map(
        (x, i) =>
          '<button class="' +
          (i === state.shiftIndex ? "on" : "") +
          '" data-action="shift" data-index="' +
          i +
          '">' +
          x.start +
          "–" +
          x.end +
          "′</button>",
      )
      .join("") +
    '</nav><div class=layout><div><div id=pitch><svg class=lines viewBox="0 0 600 600" preserveAspectRatio="none" fill="none" stroke="#a2f9db52" stroke-width="1.6"><rect x="1" y="1" width="598" height="598"/><path d="M1 300H599M153 1V101H447V1M153 599V499H447V599M226 1V36H374V1M226 599V564H374V599"/><circle cx="300" cy="300" r="66"/><circle cx="300" cy="300" r="3" fill="#ffffff88"/></svg>' +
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
          nameOf(p.id) +
          "</span><small>" +
          (p.subs.length ? "↳ " + p.subs.map(nameOf).join(" · ") : "&nbsp;") +
          "</small></button>",
      )
      .join("") +
    '</div><p id=hint>Drag to position · Tap to swap or assign backups</p><div class=row><button class=primary data-action="rotate">Build sub plan</button><button data-action="matrix">Sub plan & locks</button><button data-action="carry">Copy to later shifts</button><button data-action="print">Print</button></div></div><aside><section><h3>Bench · ' +
    (state.game.names.length - state.game.n) +
    "</h3>" +
    state.game.names
      .flatMap((x, j) => (a.some((p) => p.id === j) ? [] : [esc(x)]))
      .join(" · ") +
    benchOptions() +
    "</section><section><h3>Planned minutes</h3>" +
    minutes()
      .map(
        (v, i) =>
          "<div class=stat><span>" +
          nameOf(i) +
          '</span><progress max="' +
          state.game.total +
          '" value="' +
          v +
          '"></progress><b>' +
          v +
          "′</b></div>",
      )
      .join("") +
    "</section><section><h3>Sub plan</h3>" +
    state.game.shifts
      .map((x, i) => "<p><b>" + x.start + "′</b> &nbsp; " + plan(i) + "</p>")
      .join("") +
    "</section></aside></div>";
  let nav = $("nav");
  nav.scrollLeft =
    $("nav .on").offsetLeft - nav.offsetLeft - nav.clientWidth / 2 + 45;
  document.querySelectorAll(".player").forEach(bind);
}
export function sample() {
  state.dirty = true;
  statusText("Unsaved");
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
  state.game.settings = { firstGK: 0, secondGK: 1 };
  state.game.trials = { "9:Nora": 10 };
  for (let s of state.game.shifts)
    [8, 3, 5, 7].forEach((i, j) => (s.slots[i].subs = [9 + j]));
  home();
  state.team = state.teams.at(-1);
  openGame(0);
}
Object.assign(screens, { draw, home });
connect();

const actions = {
  addToGame,
  close: () => modal.close(),
  sample,

  pick,
  newTeam: () => roster(true),
  roster: () => roster(),
  removeGame,
  removeListedGame,
  teams: () => {
    home();
  },
  kit,
  games: () => {
    state.game = null;
    draw();
  },
  newGame: () => newGame(),
  openGame,
  details,
  duplicate: () => newGame(state.game),
  shift: (index) => {
    state.shiftIndex = index;
    draw();
  },
  resetFormation,
  rotate: setup,
  matrix: () => matrix(),
  carry,
  print: () => window.print(),
};
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (button) actions[button.dataset.action](Number(button.dataset.index));
});
document.addEventListener("change", (event) => {
  if (event.target.matches("[data-formation]")) formation(event.target.value);
});
