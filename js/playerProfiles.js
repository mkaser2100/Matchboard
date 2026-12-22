import { state, positionNumber, roleFor, esc, modal, $ } from "./shared.js";
import { change } from "./supabase.js";
import { kind } from "./optimizer.js";
export const defaults = {
  mode: "Balanced",
  keeper: "Halves",
  cap: 2,
  primary: 70,
  rest: 1,
  run: 4,
  subs: 4,
  start: true,
  continuity: true,
  backups: true,
};
export function model(from = 0) {
  const g = state.game;
  const shifts = g.shifts.map((s) => ({
    start: s.start,
    end: s.end,
    locked: !!s.locked,
    locks: s.locks || [],
    roles: s.slots.map((_, j) => positionNumber(j, s)),
    ids: s.slots.map((q) => q.id),
    backups: s.slots.map((q) => q.subs),
  }));
  const players = g.names.map((name, i) => {
    const key = g.n + ":" + name;
    const saved = g.profiles?.[key] ?? state.team.profiles?.[key];
    const j = shifts[0].ids.indexOf(i);
    const suggested =
      shifts[0].roles[j] ||
      shifts[0].roles.find((r, x) => shifts[0].backups[x].includes(i)) ||
      0;
    return {
      name,
      key,
      main: suggested,
      alt: 0,
      alt2: 0,
      gk: suggested === 1,
      target: 0,
      ...saved,
      dev: g.trials?.[key] || 0,
    };
  });
  return {
    players,
    shifts,
    settings: { ...defaults, ...g.settings, from },
    total: g.total,
    n: g.n,
  };
}
export function panel(title, html) {
  modal.classList.add("planner");
  modal.innerHTML =
    '<div class="row"><h2 style="margin-right:auto">' +
    title +
    '</h2><button data-action="close" aria-label="Close">×</button></div>' +
    html;
  if (!modal.open) modal.showModal();
}
export function profileForm(build) {
  const { players: P, shifts: S, settings: C, n, total } = model();
  const roles = [...new Set(S.flatMap((s) => s.roles))].sort((a, b) => a - b);
  const keeperSelect = (key, label, placeholder = "Auto · eligible only") =>
    '<label id="' +
    key +
    'Label">' +
    label +
    '<select aria-label="' +
    key +
    '"><option value="-1">' +
    placeholder +
    "</option>" +
    P.map(
      (p, i) =>
        '<option value="' +
        i +
        '" ' +
        (C[key] === i ? "selected" : "") +
        ">" +
        esc(p.name) +
        "</option>",
    ).join("") +
    "</select></label>";
  const halves = ["firstGK", "secondGK"];
  const halfControls = (key, h) => {
    const start = (h * total) / 2,
      mid = start + total / 4;
    const cuts = S.filter(
      (s) => s.start > start && s.start < start + total / 2,
    );
    const nearest = cuts.reduce(
      (a, b) =>
        !a || Math.abs(b.start - mid) < Math.abs(a.start - mid) ? b : a,
      null,
    );
    const selected = cuts.find((s) => s.start === C[key + "At"]) || nearest;
    return (
      '<div class="prefs" id="' +
      key +
      'Group">' +
      keeperSelect(key, h ? "Second half keeper" : "Opening keeper") +
      (cuts.length
        ? keeperSelect(
            key + "Relief",
            "Second goalie (optional)",
            "None · play full half",
          ) +
          '<label id="' +
          key +
          'AtLabel">Switch at<select aria-label="' +
          key +
          'At">' +
          cuts
            .map(
              (s) =>
                '<option value="' +
                s.start +
                '" ' +
                (s === selected ? "selected" : "") +
                ">Shift " +
                (S.indexOf(s) + 1) +
                " · " +
                s.start +
                "′</option>",
            )
            .join("") +
          "</select></label>"
        : '<small id="' +
          key +
          'Solo">Add a shift within this half to split goalkeeper time.</small>') +
      "</div>"
    );
  };
  const choice = (field, v, list) =>
    '<select aria-label="' +
    field +
    '">' +
    list
      .map(
        (r) =>
          '<option value="' +
          r +
          '" ' +
          (r === v ? "selected" : "") +
          ">" +
          (!r
            ? "—"
            : typeof r === "number"
              ? "#" + r + " " + esc(roleFor(r))
              : r) +
          "</option>",
      )
      .join("") +
    "</select>";
  const number = (field, v, max, step = 1, min = 0) =>
    '<input aria-label="' +
    field +
    '" type=number required min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" value="' +
    v +
    '">';
  const check = (id, label, on) =>
    '<label class="inline"><input id="' +
    id +
    '" type=checkbox ' +
    (on ? "checked" : "") +
    "> " +
    label +
    "</label>";
  panel(
    "Build sub plan",
    '<form id="profiles"><p>Review suggested roles before building. #4/5 and #2/3 are interchangeable. A development pick requires exactly one shift there, counts toward the secondary limit and stays specific to this game.</p>' +
      '<div class="scroll"><table><thead><tr><th>Player</th><th>Primary</th><th>Secondary 1</th><th>Secondary 2</th><th>★ Development</th><th>GK eligible</th><th>Target min</th></tr></thead><tbody>' +
      P.map(
        (p) =>
          "<tr><th>" +
          esc(p.name) +
          "</th>" +
          ["main", "alt", "alt2", "dev"]
            .map(
              (k) =>
                "<td>" +
                choice(k, p[k], [
                  0,
                  ...roles.filter((r) => r !== 1 || k === "main"),
                ]) +
                "</td>",
            )
            .join("") +
          '<td><input aria-label="Keeper" type=checkbox ' +
          (p.gk ? "checked" : "") +
          "></td><td>" +
          number("Target", Math.min(p.target, total), total, 0.5) +
          "</td></tr>",
      ).join("") +
      '</tbody></table></div><p id=budget></p><div id=tradeoff role=status></div><div class="prefs"><label>Minutes strategy' +
      choice("mode", C.mode, ["Balanced", "Equal", "Custom"]) +
      "</label><label>Keeper rotation" +
      choice("keeper", C.keeper, ["Halves", "Full game", "Flexible"]) +
      "</label><label>Generate from shift" +
      choice(
        "from",
        "1",
        S.map((_, i) => String(i + 1)),
      ) +
      "</label></div>" +
      halves.map(halfControls).join("") +
      "<details><summary>Rotation rules</summary><div class=prefs>" +
      [
        ["cap", "Secondary shifts (hard limit)", S.length],
        ["primary", "Primary outfield % goal", 100],
        ["rest", "Bench streak goal", S.length],
        ["run", "Playing streak goal", S.length],
        ["subs", "Subs per change goal", n],
      ]
        .map(
          ([k, l, m]) =>
            "<label>" + l + number(k, C[k], Math.max(m, C[k])) + "</label>",
        )
        .join("") +
      "</div>" +
      check(
        "continuity",
        "Keep defensive and midfield continuity",
        C.continuity,
      ) +
      check("backups", "Prefer assigned backups", C.backups) +
      "</details>" +
      check("start", "Preserve opening lineup", C.start) +
      check(
        "rememberRoles",
        "Reuse roles and targets for future " + n + "v" + n + " games",
        true,
      ) +
      '<small>GK minutes count toward totals. In Halves, leave the second goalie blank for a full half. To split, choose two different GK-eligible players and a switch time. The opening keeper must match a preserved lineup. Generating previews changes before you apply them.</small><div id=problem role=alert></div><div class="row"><button class=primary value=build>Preview plan</button><button value=save>Apply profiles</button><button type=button id=viewGrid>View shifts & locks</button></div></form>',
  );
  const form = $("#profiles");
  const val = (k) => form.querySelector('[aria-label="' + k + '"]').value;
  const rows = [...form.querySelectorAll("tbody tr")];
  const budget = () => {
    for (const key of halves) {
      const halvesMode = val("keeper") === "Halves";
      $("#" + key + "Group").style.display =
        halvesMode || (key === "firstGK" && val("keeper") === "Full game")
          ? "grid"
          : "none";
      const relief = $("#" + key + "ReliefLabel");
      if (!relief) {
        $("#" + key + "Solo").style.display = halvesMode ? "block" : "none";
        continue;
      }
      relief.style.display = halvesMode ? "grid" : "none";
      $("#" + key + "AtLabel").style.display =
        halvesMode && +val(key + "Relief") >= 0 ? "grid" : "none";
    }
    const bench = P.length - n,
      short = bench - Number(val("subs"));
    $("#tradeoff").textContent =
      Number(val("rest")) === 1 && short > 0 && S.length > 1
        ? "With " +
          bench +
          " on the bench, changing " +
          val("subs") +
          " players leaves " +
          short +
          " sitting again. Raise the substitution goal under Rotation rules or allow consecutive rests."
        : "";
    const sum = rows.reduce(
      (a, row) => a + Number(row.querySelector("[type=number]").value),
      0,
    );
    $("#budget").textContent =
      val("mode") === "Custom"
        ? "Targets: " +
          sum +
          " / " +
          n * total +
          " minutes. Difference: " +
          (n * total - sum) +
          " min."
        : "Available: " +
          n * total +
          " player-minutes · " +
          ((n * total) / P.length).toFixed(1) +
          " per player on average. Targets apply in Custom mode.";
  };
  budget();
  form.oninput = budget;
  function commit(action) {
    const profiles = {},
      trials = {};
    for (const [i, row] of rows.entries()) {
      const [main, alt, alt2, dev] = [...row.querySelectorAll("select")].map(
        (x) => +x.value,
      );
      const gk = row.querySelector("[type=checkbox]").checked || main === 1;
      const p = P[i],
        target = +row.querySelector("[type=number]").value;
      if (action === "build" && !main)
        throw Error("Choose a primary role for " + p.name + ".");
      if (dev && kind({ main }, dev) === "primary")
        throw Error(
          p.name +
            " already plays that role as a primary. Choose a different development role.",
        );
      if (dev && +val("cap") === 0)
        throw Error(
          "Development shifts require a secondary limit of at least one.",
        );
      profiles[p.key] = { main, alt, alt2, gk, target };
      trials[p.key] = dev;
    }
    const settings = { mode: val("mode"), keeper: val("keeper") };
    settings.firstGK = settings.keeper === "Flexible" ? -1 : +val("firstGK");
    settings.secondGK = settings.keeper === "Halves" ? +val("secondGK") : -1;
    for (const key of halves) {
      if (settings.keeper !== "Halves" || !$("#" + key + "ReliefLabel"))
        continue;
      const relief = +val(key + "Relief");
      if (relief < 0) continue;
      if (settings[key] < 0 || settings[key] === relief)
        throw Error(
          "Choose two different keepers for a split half, or select None for a full half.",
        );
      settings[key + "Relief"] = relief;
      settings[key + "At"] = +val(key + "At");
    }
    for (const id of [
      settings.firstGK,
      settings.secondGK,
      settings.firstGKRelief,
      settings.secondGKRelief,
    ])
      if (id >= 0 && !profiles[P[id].key].gk)
        throw Error(
          "Check GK eligible for " + P[id].name + " or choose another keeper.",
        );
    for (const k of ["cap", "primary", "rest", "run", "subs"])
      settings[k] = +val(k);
    for (const k of ["start", "continuity", "backups"])
      settings[k] = $("#" + k).checked;
    Object.assign(state.game, { profiles, trials, settings });
    if ($("#rememberRoles").checked)
      state.team.profiles = { ...state.team.profiles, ...profiles };
    change();
    if (action === "save") modal.close();
    else build(action === "grid" ? null : model(+val("from") - 1));
  }
  function submit(action) {
    try {
      commit(action);
    } catch (e) {
      $("#problem").textContent = e.message;
    }
  }
  $("#viewGrid").onclick = () => {
    if (form.reportValidity()) submit("grid");
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    submit(e.submitter?.value || "build");
  };
}
