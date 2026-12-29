function duration(g, name) {
  const w = g.windows?.["@" + name];
  return w ? w[1] - w[0] : Number(g.total);
}
import {
  compareSchedule,
  earlierGame,
  formatKickoff,
  scheduledDate,
} from "./schedule.js";
import { state, main, esc, popup } from "./shared.js";
import { change } from "./supabase.js";
import { model } from "./playerProfiles.js";

const key = (name) => String(name).trim().toLowerCase();
const fmt = (v) => (Number.isFinite(v) ? Number(v.toFixed(2)).toString() : "—");
const nowDate = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};
export const tone = (minutes, total) =>
  minutes == null || !(total > 0)
    ? "absent"
    : minutes / total >= 0.75 - 1e-9
      ? "high"
      : minutes / total >= 0.625 - 1e-9
        ? "medium"
        : "low";
export function plannedMinutes(game) {
  const result = game.names.map(() => 0);
  for (const s of game.shifts || []) {
    const duration = Number(s.end) - Number(s.start);
    if (!Number.isFinite(duration) || duration <= 0) continue;
    for (const id of new Set((s.slots || []).map((p) => p.id))) {
      if (Number.isInteger(id) && id >= 0 && id < result.length)
        result[id] += duration;
    }
  }
  return result;
}
export function gameMinutes(game, mode) {
  const vals =
    mode === "actual" ? game.playingTime?.actual : plannedMinutes(game);
  if (!Array.isArray(vals)) return null;
  return new Map(
    game.names.map((name, i) => [
      key(name),
      Number.isFinite(vals[i]) ? vals[i] : null,
    ]),
  );
}
function chronological(a, b) {
  return compareSchedule(b, a);
}
export function historyGames(
  team,
  {
    mode = "planned",
    format = "all",
    limit = 5,
    exclude = null,
    today = nowDate(),
  } = {},
) {
  return team.games
    .filter(
      (g) =>
        g !== exclude &&
        (mode === "actual" || !g.unplanned) &&
        !g.playingTime?.excluded &&
        (mode === "planned" || g.live?.done || g.date <= today) &&
        (format === "all" || Number(g.n) === Number(format)) &&
        (mode !== "actual" || Array.isArray(g.playingTime?.actual)),
    )
    .sort(chronological)
    .slice(0, limit);
}
export function historyRows(team, games, mode) {
  const names = new Map();
  for (const name of [...team.roster, ...games.flatMap((g) => g.names)])
    if (!names.has(key(name))) names.set(key(name), name);
  const maps = games.map((g) => gameMinutes(g, mode));
  return [...names].map(([id, name]) => {
    const values = maps.map((m) => m?.get(id) ?? null);
    let total = 0,
      possible = 0,
      count = 0;
    values.forEach((v, i) => {
      if (v !== null) {
        total += v;
        possible += duration(games[i], name);
        count++;
      }
    });
    return {
      id,
      name,
      values,
      total: count ? total : null,
      avg: count ? total / count : null,
      percent: possible ? total / possible : null,
      count,
      latest: values.findIndex((v) => v !== null),
    };
  });
}
// Targets are half-minute increments, as required by the existing Custom minutes form.
// Preserve an already valid custom budget and redistribute only what is needed.
export function recommendTargets(team, game, mode = "planned") {
  const history = historyGames(team, {
    mode,
    format: game.n,
    limit: Infinity,
    exclude: game,
    today: game.date < nowDate() ? game.date : nowDate(),
  })
    .filter((g) => earlierGame(g, game))
    .slice(0, 5);
  const maps = history.map((g) => gameMinutes(g, mode));
  const budget = Math.round(game.total * game.n * 2),
    max = Math.round(game.total * 2),
    n = game.names.length;
  if (!n || budget > n * max)
    return { rows: [], budget: budget / 2, shortfalls: 0 };
  const existing = game.names.map(
    (name) =>
      game.profiles?.[game.n + ":" + name]?.target ??
      team.profiles?.[game.n + ":" + name]?.target,
  );
  const valid =
    game.settings?.mode === "Custom" &&
    existing.every(
      (v) =>
        Number.isFinite(v) && v >= 0 && v * 2 <= max && Number.isInteger(v * 2),
    ) &&
    existing.reduce((s, v) => s + v * 2, 0) === budget;
  const base = valid
    ? existing.map((v) => v * 2)
    : game.names.map(
        (_, i) => Math.floor(budget / n) + (i < budget % n ? 1 : 0),
      );
  const caps = game.names.map((name) =>
    Math.floor(duration(game, name) * 2 + 1e-8),
  );
  if (caps.reduce((a, b) => a + b, 0) < budget)
    return { rows: [], budget: budget / 2, shortfalls: 0 };
  for (let i = 0; i < n; i++) base[i] = Math.min(base[i], caps[i]);
  for (
    let extra = budget - base.reduce((a, b) => a + b, 0);
    extra > 0;
    extra--
  ) {
    const id = base
      .map((v, i) => i)
      .filter((i) => base[i] < caps[i])
      .sort((a, b) => base[a] - base[b])[0];
    base[id]++;
  }
  const target = [...base];
  // Threshold represents at least yellow. A 60-minute game therefore requires 37.5 minutes.
  const floor = caps.map((v) => Math.min(v, Math.ceil(v * 0.625)));
  const rows = game.names.map((name, i) => {
    const values = maps.map((m) => m?.get(key(name)) ?? null);
    const j = values.findIndex((v) => v !== null);
    const last = j < 0 ? null : values[j],
      lastTotal = j < 0 ? null : duration(history[j], name);
    return {
      name,
      i,
      last,
      lastTotal,
      lastDate: j < 0 ? null : scheduledDate(history[j]),
      red: tone(last, lastTotal) === "low",
      redCount: values.filter(
        (v, k) => tone(v, duration(history[k], name)) === "low",
      ).length,
      base: base[i] / 2,
    };
  });
  const priority = rows
    .filter((r) => r.red)
    .sort(
      (a, b) =>
        a.last / a.lastTotal - b.last / b.lastTotal ||
        b.redCount - a.redCount ||
        a.i - b.i,
    );
  // Take from non-priority players with the most minutes above yellow first.
  // If the budget cannot support all yellow targets, leave remaining shortfalls visible.
  for (const r of priority) {
    while (target[r.i] < floor[r.i]) {
      const donors = rows
        .filter((d) => !d.red && target[d.i] > floor[d.i])
        .sort((a, b) => target[b.i] - target[a.i] || a.i - b.i);
      if (!donors.length) break;
      target[donors[0].i]--;
      target[r.i]++;
    }
  }
  // Existing custom targets are kept unless a red player actually needs a boost.
  return {
    rows: rows.map((r) => ({ ...r, target: target[r.i] / 2 })),
    budget: budget / 2,
    shortfalls: priority.filter((r) => target[r.i] < floor[r.i]).length,
    historyCount: history.length,
  };
}
let teamRef = null,
  filters = {};
export function resetPlayingTime() {
  teamRef = null;
  filters = {};
}
function selectOptions(values, selected) {
  return values
    .map(
      ([v, label]) =>
        '<option value="' +
        esc(v) +
        '"' +
        (String(v) === String(selected) ? " selected" : "") +
        ">" +
        esc(label) +
        "</option>",
    )
    .join("");
}
function gameTitle(g) {
  return (
    scheduledDate(g) +
    (g.opp ? " · " + g.opp : "") +
    " · " +
    g.n +
    "v" +
    g.n +
    " · " +
    fmt(g.total) +
    " min"
  );
}
function createdLabel(g) {
  const d = new Date(g.createdAt);
  return Number.isFinite(d.getTime()) ? "Created " + d.toLocaleString() : "";
}
function actualDialog(game) {
  const existing = game.playingTime?.actual;
  const vals =
    existing ||
    (game.unplanned ? game.names.map(() => 0) : plannedMinutes(game));
  popup(
    "Record actual minutes",
    "<p>" +
      esc(gameTitle(game)) +
      "</p><p>Confirm what each player actually played. Change the planned values where needed. Uncheck players who were unavailable.</p>" +
      '<div class="pt-actual-list">' +
      game.names
        .map(
          (name, i) =>
            '<div class="pt-actual-row"><label><input type="checkbox" name="a' +
            i +
            '" ' +
            (!existing || existing[i] != null ? "checked" : "") +
            "> " +
            esc(name) +
            '</label><input aria-label="Actual minutes for ' +
            esc(name) +
            '" type="number" required name="m' +
            i +
            '" min="0" max="' +
            Number(game.total) +
            '" step="any" value="' +
            (Number.isFinite(vals[i]) ? Number(vals[i].toFixed(6)) : 0) +
            '"></div>',
        )
        .join("") +
      '</div><small id="ptActualBudget"></small><p>Saving this record preserves your original lineup and stores actual minutes separately.</p>',
    "Record actual minutes",
    (d) => {
      const actual = game.names.map((_, i) =>
        d["a" + i] ? Number(d["m" + i]) : null,
      );
      if (
        actual.some(
          (v) => v !== null && (!Number.isFinite(v) || v < 0 || v > game.total),
        )
      )
        return false;
      const sum = actual.reduce((a, v) => a + (v ?? 0), 0),
        expected = game.n * game.total;
      if (
        Math.abs(sum - expected) > 0.02 &&
        !confirm(
          "Actual total is " +
            fmt(sum) +
            " of " +
            fmt(expected) +
            " available player-minutes. Record it anyway?",
        )
      )
        return false;
      game.playingTime = {
        ...game.playingTime,
        actual,
        source: "manual",
        recordedAt: new Date().toISOString(),
      };
      change(false);
      return true;
    },
  );
  const form = document.querySelector("dialog form");
  const update = () => {
    const data = new FormData(form);
    let sum = 0;
    game.names.forEach((_, i) => {
      const on = data.has("a" + i);
      form.elements["m" + i].disabled = !on;
      if (on) sum += Number(form.elements["m" + i].value) || 0;
    });
    form.querySelector("#ptActualBudget").textContent =
      fmt(sum) + " / " + fmt(game.n * game.total) + " available player-minutes";
  };
  form.oninput = update;
  update();
}
export function renderPlayingTime({ openGame, applyTargets, newGame }) {
  const team = state.team,
    current = state.game;
  if (teamRef !== team) {
    teamRef = team;
    filters = {
      mode: current?.live?.done ? "actual" : "planned",
      format: current ? String(current.n) : "all",
      limit: 5,
      sort: "name",
      target:
        current && current.date >= nowDate() && !current.playingTime?.actual
          ? team.games.indexOf(current)
          : (team.games
              .map((g, i) => ({ g, i }))
              .filter(
                ({ g }) =>
                  g.date >= nowDate() &&
                  !g.playingTime?.actual &&
                  !g.playingTime?.excluded,
              )
              .sort((a, b) => compareSchedule(a.g, b.g))[0]?.i ?? null),
    };
  }
  const f = filters;
  const candidates = team.games
    .map((g, i) => ({ g, i }))
    .filter(({ g }) => !g.playingTime?.actual && !g.playingTime?.excluded)
    .sort((a, b) => compareSchedule(a.g, b.g));
  if (f.target !== null && !candidates.some(({ i }) => i === f.target))
    f.target = candidates.find(({ g }) => g.date >= nowDate())?.i ?? null;
  const target = team.games[f.target];
  const games = historyGames(team, {
    ...f,
    limit: Number(f.limit),
    // The overview includes the plan being edited. Recommendations filter separately.
    exclude: null,
  });
  const rows = historyRows(team, games, f.mode);
  const rec = target ? recommendTargets(team, target, f.mode) : null;
  const avg =
    rows.filter((r) => r.avg !== null).reduce((s, r) => s + r.avg, 0) /
    rows.filter((r) => r.avg !== null).length;
  const mostRecent = rows.filter(
    (r) =>
      r.latest >= 0 &&
      tone(r.values[r.latest], duration(games[r.latest], r.name)) === "low",
  ).length;
  rows.sort((a, b) =>
    f.sort === "recent"
      ? (a.values[a.latest] == null
          ? Infinity
          : a.values[a.latest] / duration(games[a.latest], a.name)) -
          (b.values[b.latest] == null
            ? Infinity
            : b.values[b.latest] / duration(games[b.latest], b.name)) ||
        a.name.localeCompare(b.name)
      : f.sort === "average"
        ? (a.percent ?? Infinity) - (b.percent ?? Infinity) ||
          a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name),
  );
  const cell = (value, total) =>
    '<span class="pt-cell ' +
    tone(value, total) +
    '">' +
    fmt(value) +
    (value === null ? "" : "′") +
    "</span>";
  const controls =
    '<div class="pt-controls"><label>Data<select id="ptMode">' +
    selectOptions(
      [
        ["planned", "Planned"],
        ["actual", "Recorded actual"],
      ],
      f.mode,
    ) +
    '</select></label><label>Format<select id="ptFormat">' +
    selectOptions(
      [["all", "All formats"], ...[5, 7, 9, 11].map((n) => [n, n + "v" + n])],
      f.format,
    ) +
    '</select></label><label>Games<select id="ptLimit">' +
    selectOptions(
      [
        [5, "Last 5"],
        [10, "Last 10"],
        [20, "Last 20"],
        [10000, "All"],
      ],
      f.limit,
    ) +
    '</select></label><label>Sort by<select id="ptSort">' +
    selectOptions(
      [
        ["name", "Player"],
        ["recent", "Lowest recent %"],
        ["average", "Lowest average %"],
      ],
      f.sort,
    ) +
    "</select></label></div>";
  const period =
    Number(f.limit) === 10000
      ? "All games"
      : "Last " + Number(f.limit) + " games";
  main.innerHTML =
    '<section class="pt-dashboard"><div class="pt-heading pt-summary-heading"><h2>Playing time</h2><span class="pt-period">' +
    esc(period) +
    "</span></div>" +
    '<div class="pt-stats"><div><small>Avg. minutes</small><strong>' +
    (Number.isFinite(avg) ? Number(avg.toFixed(1)) : "—") +
    '</strong></div><div class="pt-needs-time" title="Below 62.5% in the last available game"><small>Need more time</small><strong>' +
    (rows.some((r) => r.latest >= 0) ? mostRecent : "—") +
    "</strong></div><div><small>Games shown</small><strong>" +
    games.length +
    "</strong></div></div>" +
    '<div class="pt-toolbar"><small>' +
    (f.mode === "actual" ? "Recorded actual minutes" : "Planned minutes") +
    '</small><div class="pt-head-actions">' +
    (current ? '<button data-action="resumeGame">Back to game</button>' : "") +
    '<button id="ptManage">Manage history</button></div></div>' +
    controls +
    '<div class="pt-legend"><span class="pt-cell low">Red · under 62.5%</span><span class="pt-cell medium">Yellow · 62.5% to under 75%</span><span class="pt-cell high">Green · 75%+</span><span class="pt-cell absent">— unavailable / unrecorded</span></div>' +
    '<p class="pt-note">' +
    (f.mode === "actual"
      ? "Games marked “from plan” use planned minutes saved as actual."
      : "Planned minutes include upcoming games with applied plans. Targets use only games before the selected match.") +
    " Colors show the share of available minutes played. Need more time counts players below 62.5% in their last available game. Averages exclude unavailable players.</p>" +
    (games.length
      ? '<div class="pt-scroll" tabindex="0" aria-label="Playing time history"><table><thead><tr><th>Player</th>' +
        games
          .map(
            (g, i) =>
              '<th><button class="pt-game-link" data-pt-game="' +
              i +
              '">' +
              esc(g.date) +
              (formatKickoff(g)
                ? "<small>" + esc(formatKickoff(g)) + "</small>"
                : "") +
              "<small>" +
              esc(g.opp || "No opponent") +
              " · " +
              g.n +
              "v" +
              g.n +
              "<br>" +
              fmt(g.total) +
              " min" +
              (g.date > nowDate() && !g.live?.done ? " · upcoming" : "") +
              (g.playingTime?.actual ? (g.playingTime.source === "planned" ? " · from plan" : " · recorded") : "") +
              "</small></button></th>",
          )
          .reverse() // Display oldest first without changing recency calculations.
          .join("") +
        "<th>Avg min</th><th>Total min</th><th>Play %</th></tr></thead><tbody>" +
        rows
          .map(
            (r, i) =>
              '<tr><th><button class="pt-player-link" data-pt-player="' +
              i +
              '">' +
              esc(r.name) +
              "</button></th>" +
              r.values
                .map(
                  (v, j) =>
                    "<td>" + cell(v, duration(games[j], r.name)) + "</td>",
                )
                .reverse() // Keep each value aligned with its game header.
                .join("") +
              "<td>" +
              fmt(r.avg) +
              "</td><td>" +
              fmt(r.total) +
              "</td><td>" +
              fmt(r.percent === null ? null : r.percent * 100) +
              (r.percent === null ? "" : "%") +
              "</td></tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : '<div class="pt-empty">No ' +
        (f.mode === "actual" ? "recorded games" : "game plans") +
        " match these filters. " +
        (f.mode === "actual"
          ? "Use Manage history to record minutes."
          : "Apply a sub plan or copy starters to later shifts. Check Format and Manage history for excluded games.") +
        "</div>") +
    '<div class="pt-next"><div class="pt-heading"><div><h3>Next-game targets</h3><small>Use recent history to help players who received fewer minutes.</small></div><button id="ptNewGame">+ New game</button></div><label>Game to plan<select id="ptTarget">' +
    selectOptions(
      [
        ["", "Select a game"],
        ...candidates.map(({ g, i }) => [
          i,
          gameTitle(g) + (createdLabel(g) ? " · " + createdLabel(g) : ""),
        ]),
      ],
      f.target ?? "",
    ) +
    "</select></label>" +
    (rec
      ? '<p class="pt-note">Uses up to five earlier ' +
        target.n +
        "v" +
        target.n +
        " games in " +
        (f.mode === "actual" ? "recorded actual" : "planned") +
        " mode. Red players are prioritized toward yellow within the available " +
        fmt(rec.budget) +
        " player-minutes. " +
        (rec.historyCount === 0
          ? "No earlier eligible games. Choose a later game to use earlier minutes. "
          : "Based on " +
            rec.historyCount +
            (rec.historyCount === 1 ? " earlier game. " : " earlier games. ")) +
        (rec.shortfalls
          ? rec.shortfalls +
            " red player(s) cannot reach yellow without reducing another player below yellow. "
          : "") +
        'Targets are suggestions. Position eligibility, goalkeeper rules and locks can affect the final plan.</p><div class="pt-scroll"><table class="pt-target-table"><thead><tr><th>Player</th><th>Last available game</th><th>Current baseline</th><th>Suggested target</th></tr></thead><tbody>' +
        rec.rows
          .map(
            (r) =>
              "<tr><th>" +
              esc(r.name) +
              (r.red ? ' <small class="pt-priority">Priority</small>' : "") +
              "</th><td>" +
              cell(r.last, r.lastTotal) +
              (r.lastDate ? " <small>" + esc(r.lastDate) + "</small>" : "") +
              "</td><td>" +
              fmt(r.base) +
              "′</td><td>" +
              cell(r.target, duration(target, r.name)) +
              (r.target > r.base
                ? " <small>+" + fmt(r.target - r.base) + "′</small>"
                : "") +
              "</td></tr>",
          )
          .join("") +
        '</tbody></table></div><div class="pt-footer"><strong>Target budget ' +
        fmt(rec.rows.reduce((s, r) => s + r.target, 0)) +
        " / " +
        fmt(rec.budget) +
        ' min</strong><button class="primary" id="ptApply" ' +
        (!rec.historyCount || !rec.rows.length ? "disabled" : "") +
        ">Use suggested targets</button></div>"
      : '<p class="pt-note">Select an existing game or create a fresh game to review suggested targets.</p>') +
    "</div></section>";
  if (rec?.historyCount) {
    const suggestions = rec.rows.filter((r) => r.red || r.target > r.base);
    if (suggestions.length) {
      const summary = document.createElement("div");
      summary.className = "historyFocus";
      summary.innerHTML =
        "<strong>Next game · " +
        esc(gameTitle(target)) +
        "</strong>" +
        suggestions
          .map(
            (r) =>
              "<div>" +
              esc(r.name) +
              " " +
              cell(r.last, r.lastTotal) +
              " → " +
              cell(r.target, duration(target, r.name)) +
              "</div>",
          )
          .join("") +
        "<button type=button>Review targets ↓</button>";
      summary.querySelector("button").onclick = () =>
        main.querySelector(".pt-next").scrollIntoView({ block: "start" });
      main.querySelector(".pt-toolbar").after(summary);
    }
  }
  const redraw = () => renderPlayingTime({ openGame, applyTargets, newGame });
  for (const [id, k] of [
    ["ptMode", "mode"],
    ["ptFormat", "format"],
    ["ptLimit", "limit"],
    ["ptSort", "sort"],
    ["ptTarget", "target"],
  ]) {
    main.querySelector("#" + id).onchange = (e) => {
      f[k] =
        k === "target"
          ? e.target.value === ""
            ? null
            : Number(e.target.value)
          : e.target.value;
      redraw();
    };
  }
  const gameActions = (g) => {
    popup(
      "Game history",
      "<p>" +
        esc(gameTitle(g)) +
        "</p><p>" +
        (g.playingTime?.actual
          ? "Actual minutes recorded."
          : "Actual minutes have not been recorded.") +
        '</p><div class="pt-dialog-actions"><button type="button" id="ptRecord">' +
        (g.playingTime?.actual
          ? "Edit actual minutes"
          : "Record actual minutes") +
        '</button><button type="button" id="ptOpen">Open lineup</button><button type="button" id="ptExclude">' +
        (g.playingTime?.excluded
          ? "Include in history"
          : "Exclude from history") +
        "</button></div><small>Exclude duplicate or cancelled plans without deleting them.</small>",
      null,
    );
    const dialog = document.querySelector("dialog");
    dialog.querySelector("#ptRecord").disabled = g.date > nowDate() && !g.live?.done;
    dialog.querySelector("#ptRecord").onclick = () => {
      dialog.close();
      actualDialog(g);
    };
    dialog.querySelector("#ptOpen").onclick = () => {
      dialog.close();
      openGame(team.games.indexOf(g));
    };
    dialog.querySelector("#ptExclude").onclick = () => {
      g.playingTime = { ...g.playingTime, excluded: !g.playingTime?.excluded };
      dialog.close();
      change(false);
    };
  };
  main
    .querySelectorAll("[data-pt-game]")
    .forEach(
      (b) => (b.onclick = () => gameActions(games[Number(b.dataset.ptGame)])),
    );
  main.querySelectorAll("[data-pt-player]").forEach(
    (b) =>
      (b.onclick = () => {
        const r = rows[Number(b.dataset.ptPlayer)];
        popup(
          esc(r.name),
          '<div class="pt-player-history">' +
            games
              .map(
                (g, i) =>
                  "<p>" +
                  esc(gameTitle(g)) +
                  " " +
                  cell(r.values[i], duration(g, r.name)) +
                  "</p>",
              )
              .join("") +
            "</div><p>Average " +
            fmt(r.avg) +
            " min across " +
            r.count +
            " available games.</p>",
          null,
        );
      }),
  );
  main.querySelector("#ptManage").onclick = () => {
    const sorted = [...team.games].sort(chronological);
    popup(
      "Manage history",
      '<p>Record actual minutes or exclude alternate plans. Match dates alone do not confirm that games were played.</p><div class="pt-manage">' +
        sorted
          .map(
            (g, i) =>
              '<button type="button" data-history-index="' +
              i +
              '">' +
              esc(gameTitle(g)) +
              "<small>" +
              (g.playingTime?.excluded
                ? "Excluded"
                : g.playingTime?.actual
                  ? "Actual recorded"
                  : "Planned") +
              (createdLabel(g) ? " · " + esc(createdLabel(g)) : "") +
              "</small></button>",
          )
          .join("") +
        "</div>",
      null,
    );
    document.querySelectorAll("[data-history-index]").forEach(
      (b) =>
        (b.onclick = () => {
          document.querySelector("dialog").close();
          gameActions(sorted[Number(b.dataset.historyIndex)]);
        }),
    );
  };
  main.querySelector("#ptNewGame").onclick = newGame;
  if (rec)
    main.querySelector("#ptApply").onclick = () =>
      applyTargets(target, rec.rows);
}
export function setRecommendedTargets(game, rows) {
  state.game = game;
  const profiles = { ...game.profiles };
  const players = model().players;
  for (const p of players) {
    const target = rows.find((r) => r.name === p.name)?.target;
    profiles[p.key] = { ...p, target };
    delete profiles[p.key].name;
    delete profiles[p.key].key;
    delete profiles[p.key].dev;
    delete profiles[p.key].absent;
  }
  game.profiles = profiles;
  game.settings = { ...game.settings, mode: "Custom", rememberRoles: false };
}

