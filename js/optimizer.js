// Each variable x_t_i_r assigns one player to one role in one shift.
// Keep names out of the solver model. All times are minutes.
export function kind(p, r) {
  if (!r) return "bench";
  if (r === 1) return p.gk ? "keeper" : "invalid";
  if (r === p.dev) return "trial";
  const pair = (x) => (x === 5 ? 4 : x === 3 ? 2 : x);
  if (pair(p.main) === pair(r)) return "primary";
  return [p.alt, p.alt2].some((x) => pair(x) === pair(r))
    ? "secondary"
    : "invalid";
}
// The effective target is shared by the planner and its review screen.
export function suggestedMinutes(m, weighted = false) {
  const totals = m.players.map(() => 0);
  const weights = m.players.map(p => weighted ? ({more:1.25,less:0.75}[p.timePreference] || 1) : 1);
  for (const [t,s] of m.shifts.entries()) {
    const duration = s.end-s.start;
    const eligible = m.players.map((p,i)=>i).filter(i=>!m.players[i].absent?.[t]);
    // Allocate whole shifts, favoring the lowest weighted accumulated time.
    eligible.sort((a,b)=>totals[a]/weights[a]-totals[b]/weights[b] || a-b);
    for (const i of eligible.slice(0,m.n)) totals[i]+=duration;
  }
  return totals;
}
export function minuteTarget(m, p) {
  if (m.settings.mode === "Custom") return Number(p.target || 0);
  if (m.settings.mode === "Balanced" && m.players.some(q=>q.timePreference && q.timePreference!=="standard"))
    return suggestedMinutes(m,true)[m.players.indexOf(p)] || 0;
  return m.shifts.reduce((sum,s,t)=>sum+(p.absent?.[t]?0:(s.end-s.start)*m.n/Math.max(1,m.players.filter(q=>!q.absent?.[t]).length)),0);
}
// Adjustment to frozen planned minutes based on the actual live log.
export function minuteOffset(m, i) {
  if (!m.liveCredit) return 0;
  const prefix = m.shifts.slice(0, m.settings.from).reduce(
    (a, s) => a + (s.ids.includes(i) ? s.end - s.start : 0), 0);
  return (m.liveCredit[i] ?? prefix) - prefix;
}
// Keep period and handoff comparisons consistent across planning and validation.
// The tolerance handles harmless floating-point differences in saved timestamps.
export const sameTime = (a, b) => Math.abs(a - b) <= 1e-7;
const before = (a, b) => a < b && !sameTime(a, b);
const atHalftime = (c, s, total) => c.halves !== 1 && sameTime(s.start, total / 2);
const keeperKey = (c, s, total) =>
  c.halves === 1 || before(s.start, total / 2) ? "firstGK" : "secondGK";
export function isInsidePeriod(time, start, end) {
  return before(start, time) && before(time, end);
}
export function keeperChangeAllowed(c, s, total) {
  if (c.keeper !== "Halves") return c.keeper === "Flexible";
  const key = keeperKey(c, s, total);
  return (
    atHalftime(c, s, total) ||
    (c[key + "Relief"] >= 0 && sameTime(s.start, c[key + "At"]))
  );
}
export function requiredKeeper(c, s, total) {
  if (c.keeper === "Flexible") return -1;
  if (c.keeper === "Full game") return c.firstGK ?? -1;
  const key = keeperKey(c, s, total);
  if (c[key + "Relief"] >= 0 && (s.start >= c[key + "At"] || sameTime(s.start, c[key + "At"])))
    return c[key + "Relief"];
  return c[key] ?? -1;
}
// Kit changes are only relevant when a keeper can actually change within a period.
// At halftime the players can swap directly between goal and outfield.
const kitHandoff = (c, s, total) =>
  !atHalftime(c, s, total) && keeperChangeAllowed(c, s, total);
// The four rotation preferences are stored on the game and remembered per team/format.
export function rotationPreferences(c = {}) {
  return {
    allowConsecutiveRests: c.allowConsecutiveRests === true,
    rest: Math.max(2, Number.isInteger(c.rest) ? c.rest : 2),
    requireBothHalves: c.requireBothHalves !== false,
    autoSubs: c.autoSubs !== false,
    subs: Math.max(0, Number.isInteger(c.subs) ? c.subs : 4),
  };
}
// Competitive prioritizes primary roles without overriding mandatory participation.
export function flexibleSecondaryCap(c) {
  return c.cap === 1 && c.primary === 90;
}
export function restLimit(c) {
  const r = rotationPreferences(c);
  return r.allowConsecutiveRests ? r.rest : 1;
}
export function substitutionGoal(c, n, count) {
  const r = rotationPreferences(c);
  const bench = Math.max(0, count - n);
  return Math.min(
    n,
    r.autoSubs ? bench : Math.max(r.subs, restLimit(c) === 1 ? bench : 0),
  );
}
// A shift contributes to a half if it includes positive playing time in that half.
export function halfShifts(shifts, total, halves = 2) {
  if (halves === 1) return [shifts.map((_, t) => t)];
  return [
    shifts.flatMap((s, t) => (before(s.start, total / 2) && before(0, s.end) ? [t] : [])),
    shifts.flatMap((s, t) => (before(s.start, total) && before(total / 2, s.end) ? [t] : [])),
  ];
}
const fixedShift = (c, s, t) =>
  s.locked || t < (c.from ?? 0) || (!t && c.start);
const roleAt = (s, row, i) => s.roles[row.indexOf(i)] || 0;
const span = (S, a, b) => S[a].start + "′–" + S[b].end + "′";

// Shared validation is also run on solver output, including an incumbent returned at a time limit.
export function hardIssues(m, rows) {
  const { players: P, shifts: S, settings: c, total, n } = m;
  const issues = [];
  const add = (key, message, cells = [], keys = [key]) =>
    issues.push({ key, message, cells, keys });
  const limit = restLimit(c),
    halves = halfShifts(S, total, c.halves);
  S.forEach((s, t) => {
    const row = rows[t] || [],
      prev = rows[t - 1] || [];
    if (row.length !== n || new Set(row).size !== n || row.some((i) => !P[i])) {
      add(
        "lineup-" + t,
        "Shift " +
          (t + 1) +
          " must have " +
          n +
          " different available players.",
        P.map((_, i) => [i, t]),
      );
    }
    const j = s.roles.indexOf(1),
      keeper = row[j],
      required = requiredKeeper(c, s, total);
    if (j < 0 || (required >= 0 && keeper !== required)) {
      const cells = [keeper, required].filter((i) => P[i]).map((i) => [i, t]);
      add(
        "keeper-" + t,
        "Keeper selection conflict in shift " + (t + 1) + ".",
        cells,
      );
    }
    if (
      t &&
      !keeperChangeAllowed(c, s, total) &&
      keeper !== prev[S[t - 1].roles.indexOf(1)]
    ) {
      add(
        "keeper-change-" + t,
        "Keeper changes outside an approved handoff at " + s.start + "′.",
        [keeper, prev[S[t - 1].roles.indexOf(1)]]
          .filter((i) => P[i])
          .map((i) => [i, t]),
      );
    }
    if (t && kitHandoff(c, s, total)) {
      const outgoing = prev[S[t - 1].roles.indexOf(1)];
      if (outgoing !== keeper) {
        if (P[outgoing] && row.includes(outgoing))
          add("keeper-kit-off-" + t, P[outgoing].name + " must rest in shift " + (t + 1) + " after leaving goal to remove goalkeeper kit.", [[outgoing, t]]);
        if (P[keeper] && prev.includes(keeper))
          add("keeper-kit-on-" + t, P[keeper].name + " must rest in shift " + t + " before entering goal to put on goalkeeper kit.", [[keeper, t - 1]]);
      }
    }
    P.forEach((p, i) => {
      const r = roleAt(s, row, i);
      if (kind(p, r) === "invalid")
        add(
          "role-" + i + "-" + t,
          p.name + " isn’t approved for #" + r + " in shift " + (t + 1) + ".",
          [[i, t]],
        );
      if (
        (fixedShift(c, s, t) || s.locks.includes(i)) &&
        roleAt(s, s.ids, i) !== r
      )
        add(
          "lock-" + i + "-" + t,
          p.name + " has a fixed assignment in shift " + (t + 1) + ".",
          [[i, t]],
        );
    });
  });
  P.forEach((p, i) => {
    const alt = [],
      trial = [];
    let offStart = -1;
    function endRest(end) {
      if (offStart < 0) return;
      const length = end - offStart;
      if (length > limit) {
        const times = Array.from({ length }, (_, j) => offStart + j);
        add(
          "rest-" + i + "-" + offStart,
          p.name +
            " · " +
            length +
            " consecutive rests (" +
            span(S, offStart, end - 1) +
            "). Maximum " +
            limit +
            ".",
          times.map((t) => [i, t]),
          times.slice(limit).map((t) => "rest-window-" + i + "-" + (t - limit)),
        );
      }
      offStart = -1;
    }
    S.forEach((s, t) => {
      const r = roleAt(s, rows[t] || [], i),
        k = kind(p, r);
      if (p.absent?.[t]) {
        endRest(t);
        if (r)
          add(
            "absent-" + i + "-" + t,
            p.name + " is unavailable in shift " + (t + 1),
            [[i, t]],
          );
        return;
      }
      if (!r && offStart < 0) offStart = t;
      if (r) endRest(t);
      if (k === "trial") trial.push(t);
      if (k === "secondary" || k === "trial") alt.push(t);
    });
    endRest(S.length);
    if (!flexibleSecondaryCap(c) && alt.length > c.cap)
      add(
        "cap-" + i,
        p.name + " exceeds the secondary limit.",
        alt.map((t) => [i, t]),
      );
    if (trial.length > 1)
      add(
        "trial-" + i,
        p.name + " has more than one development shift.",
        trial.map((t) => [i, t]),
      );
    if (rotationPreferences(c).requireBothHalves)
      halves.forEach((times, h) => {
        if (
          times.some((t) => !p.absent?.[t]) &&
          !times.some((t) => rows[t]?.includes(i))
        )
          add(
            "half-" + i + "-" + h,
            p.name +
              " has no playing time in the " +
              (h ? "second" : "first") +
              " half.",
            times.map((t) => [i, t]),
          );
      });
  });
  return issues;
}

// Detect obvious impossibilities before optimization, including a fixed goalkeeper with no outfield role.
function possiblePlay(m, i, t) {
  const { players: P, shifts: S, settings: c, total } = m;
  const s = S[t],
    req = requiredKeeper(c, s, total);
  const pos = s.ids.indexOf(i);
  if (fixedShift(c, s, t) || s.locks.includes(i)) {
    return (
      pos >= 0 &&
      kind(P[i], s.roles[pos]) !== "invalid" &&
      (req < 0 || (s.roles[pos] === 1 ? req === i : req !== i))
    );
  }
  return s.roles.some(
    (r, j) =>
      kind(P[i], r) !== "invalid" &&
      !(s.locks.includes(s.ids[j]) && s.ids[j] !== i) &&
      (req < 0 || (r === 1 ? req === i : req !== i)),
  );
}

export function rotationConflict(m) {
  const { players: P, shifts: S, settings: c, total, n } = m;
  const limit = restLimit(c);
  if (
    !P.some((p) => p.absent?.some(Boolean)) &&
    S.length > limit &&
    P.length > n * (limit + 1)
  )
    return (
      "With " +
      P.length +
      " players and " +
      n +
      " spots, the " +
      limit +
      "-shift rest limit is impossible. Select fewer available players or allow longer rests."
    );
  const halves = halfShifts(S, total, c.halves);
  if (rotationPreferences(c).requireBothHalves) {
    for (let h = 0; h < halves.length; h++) {
      if (
        halves[h].length * n <
        P.filter((p) => halves[h].some((t) => !p.absent?.[t])).length
      )
        return (
          "There are too few lineup spots in the " +
          (h ? "second" : "first") +
          " half for every player. Use shorter shifts, select fewer available players, or turn off the both-halves rule."
        );
    }
  }
  const available = P.map((_, i) => S.map((_, t) => possiblePlay(m, i, t)));
  const action =
    "Approve an outfield/secondary role, adjust goalkeeper rotation, release conflicting future locks, or change the rest or both-halves rule.";
  const problems = [];
  P.forEach((p, i) => {
    const a = available[i];
    for (let t = 0; t + limit < S.length; t++) {
      if (p.absent?.slice(t, t + limit + 1).some(Boolean)) continue;
      if (!a.slice(t, t + limit + 1).some(Boolean)) {
        problems.push(
          p.name +
            " cannot play in any shift at " +
            span(S, t, t + limit) +
            ". " +
            (p.gk
              ? "Check their goalkeeper and outfield roles."
              : "Check approved positions and locks."),
        );
        break;
      }
    }
    if (rotationPreferences(c).requireBothHalves)
      halves.forEach((times, h) => {
        if (times.some((t) => !p.absent?.[t]) && !times.some((t) => a[t]))
          problems.push(
            p.name +
              " has no eligible, unlocked assignment in the " +
              (h ? "second" : "first") +
              " half.",
          );
      });
  });
  return problems.length
    ? problems.slice(0, 4).join("\n") +
        (problems.length > 4 ? "\nMore players have similar conflicts." : "") +
        "\n" +
        action
    : "";
}
export function solve(model, highs, diagnostic = false) {
  const { players: P, shifts: S, settings: C, total, n } = model;
  const ids = P.map((_, i) => i),
    times = S.map((_, t) => t);
  const fail = (m) => {
    throw Error(m);
  };
  if (C.mode === "Custom") {
    const sum = P.reduce((a, p) => a + p.target, 0);
    if (Math.abs(sum - total * n) > 0.001)
      fail(
        "Custom targets total " +
          sum +
          " minutes. Adjust them to " +
          total * n +
          " minutes.",
      );
  }
  if (
    C.keeper === "Halves" &&
    C.halves !== 1 &&
    S.some((s) => before(s.start, total / 2) && before(total / 2, s.end))
  )
    fail(
      "A shift crosses halftime. Choose Flexible keepers or use shifts that end at halftime.",
    );
  if (C.keeper === "Halves")
    for (const key of C.halves === 1 ? ["firstGK"] : ["firstGK", "secondGK"]) {
      if (!(C[key + "Relief"] >= 0)) continue;
      const at = C[key + "At"],
        start = key === "firstGK" ? 0 : total / 2;
      if (!(
        isInsidePeriod(at, start, start + total / (C.halves === 1 ? 1 : 2)) &&
        S.some((s) => sameTime(s.start, at))
      ))
        fail("Choose a handoff shift within the half.");
      if (!(C[key] >= 0) || C[key] === C[key + "Relief"])
        fail("Select two different keepers for a split half.");
    }
  const cost = [],
    minuteCost = [],
    rules = [],
    binary = [];
  let serial = 0;
  const term = (v, k = 1) => [v, k];
  function expr(list) {
    return list
      .map(
        ([v, k], i) => (k < 0 ? " - " : i ? " + " : "") + Math.abs(k) + " " + v,
      )
      .join("");
  }
  function rule(list, op, rhs, penalty = 0) {
    if (penalty) {
      const z = "z" + serial++;
      cost.push(term(z, penalty));
      list = [...list, term(z, op === ">=" ? 1 : -1)];
    }
    if (!list.length) {
      if (
        (op === ">=" && 0 >= rhs) ||
        (op === "<=" && 0 <= rhs) ||
        (op === "=" && rhs === 0)
      )
        return;
      fail(
        "An assignment rule has no eligible players. Check approved positions and locks.",
      );
    }
    rules.push(" c" + rules.length + ": " + expr(list) + " " + op + " " + rhs);
  }
  const X = S.map((s, t) =>
    P.map((p, i) =>
      s.roles.map((r, j) => {
        const k = kind(p, r);
        if (p.absent?.[t] || k === "invalid") return null;
        const v = "x" + t + "_" + i + "_" + j;
        binary.push(v);
        const back = C.backups && s.backups[j].includes(i);
        cost.push(
          term(
            v,
            1 +
              (k === "secondary" && C.favorPrimary !== false ? 8 : 0) +
              (back ? 0 : 3),
          ),
        );
        return v;
      }),
    ),
  );
  const play = (t, i) => X[t][i].filter(Boolean).map((v) => term(v));
  const outfield = (t, i) => X[t][i].filter((v,j) => v && S[t].roles[j] !== 1).map(v => term(v));
  const keeperTerms = (t,i) => X[t][i].filter((v,j) => v && S[t].roles[j] === 1).map(v => term(v));
  for (const [t, s] of S.entries()) {
    const goalie = s.roles.indexOf(1);
    if (goalie < 0)
      fail("Restore position #1 for the keeper in shift " + (t + 1) + ".");
    const required = requiredKeeper(C, s, total);
    if (required >= 0) {
      if (!X[t][required]?.[goalie]) fail("Approve the selected goalkeeper.");
      if (
        s.ids[goalie] !== required &&
        (s.locked || t < C.from || (!t && C.start))
      )
        fail(
          "The keeper selection conflicts with the fixed lineup in shift " +
            (t + 1) +
            ".",
        );
      rule([term(X[t][required][goalie])], "=", 1);
    }
    const pinned = s.locked || t < C.from || (C.start && t === 0);
    for (const [j, r] of s.roles.entries()) {
      const vars = ids.map((i) => X[t][i][j]).filter(Boolean);
      if (!vars.length)
        fail(
          "Shift " +
            (t + 1) +
            " needs #" +
            r +
            ". Approve a player for this position in Profiles.",
        );
      rule(
        vars.map((v) => term(v)),
        "=",
        1,
      );
    }
    for (const i of ids) {
      const a = play(t, i),
        j = s.ids.indexOf(i);
      if (a.length) rule(a, "<=", 1);
      if (pinned || s.locks.includes(i)) {
        if (j < 0) {
          if (a.length) rule(a, "=", 0);
        } else if (X[t][i][j]) rule([term(X[t][i][j])], "=", 1);
        else
          fail(
            P[i].name +
              " is fixed at #" +
              s.roles[j] +
              " in shift " +
              (t + 1) +
              ". Approve this role or release the lock.",
          );
      }
      if (!t) continue;
      const prev = S[t - 1];
      // A mid-half keeper transition requires a bench shift on the adjacent side.
      // Continuing in goal is allowed; only GK-to-outfield transitions are prohibited.
      if (kitHandoff(C, s, total)) {
        rule([...keeperTerms(t-1,i), ...outfield(t,i)], "<=", 1);
        rule([...outfield(t-1,i), ...keeperTerms(t,i)], "<=", 1);
      }
      const y = "in" + t + "_" + i;
      rule(
        [...a, ...play(t - 1, i).map(([v]) => term(v, -1)), term(y, -1)],
        "<=",
        0,
      );
      rule([term(y), ...play(t - 1, i)], "<=", 1);
      rule([term(y), ...a.map(([v]) => term(v, -1))], "<=", 0);
      cost.push(term(y, 2));
      for (const [j, r] of s.roles.entries()) {
        const v = X[t][i][j],
          w = X[t - 1][i][prev.roles.indexOf(r)];
        if (r === 1 && !keeperChangeAllowed(C, s, total) && !!v !== !!w)
          rule([term(v || w)], "=", 0);
        if (!v) continue;
        if (r === 1 && !keeperChangeAllowed(C, s, total) && w)
          rule([term(v), term(w, -1)], "=", 0);
        if (w) rule([term(v), term(w, -1), term(y, -1)], "<=", 0, 6);
      }
    }
    if (t) {
      rule(
        ids.map((i) => term("in" + t + "_" + i)),
        "<=",
        substitutionGoal(C, n, P.length),
        35,
      );
      for (const group of [
        [4, 5],
        [6, 8, 10],
      ]) {
        if (
          !C.continuity ||
          !group.every((r) => s.roles.includes(r) && S[t - 1].roles.includes(r))
        )
          continue;
        const stays = [];
        for (const i of ids) {
          const now = group
            .map((r) => X[t][i][s.roles.indexOf(r)])
            .filter(Boolean);
          const before = group
            .map((r) => X[t - 1][i][S[t - 1].roles.indexOf(r)])
            .filter(Boolean);
          if (!now.length || !before.length) continue;
          const v = "stay" + group[0] + "_" + t + "_" + i;
          for (const row of [now, before])
            rule([...row.map((x) => term(x)), term(v, -1)], ">=", 0);
          stays.push(term(v));
        }
        rule(stays, ">=", 1, group[0] === 4 ? 32 : 12);
      }
    }
  }
  const conflict = rotationConflict(model);
  if (conflict) fail(conflict);
  const halves = halfShifts(S, total, C.halves);
  for (const [i, p] of P.entries()) {
    if (rotationPreferences(C).requireBothHalves)
      for (const half of halves)
        if (half.some((t) => !p.absent?.[t]))
          rule(
            half.flatMap((t) => play(t, i)),
            ">=",
            1,
          );
    const mins = [],
      alt = [],
      trial = [],
      share = [];
    for (const t of times) {
      const s = S[t],
        d = s.end - s.start;
      X[t][i].forEach((v, j) => {
        if (!v) return;
        const k = kind(p, s.roles[j]);
        mins.push(term(v, d));
        if (k === "secondary" || k === "trial") alt.push(term(v));
        if (k === "trial") trial.push(term(v));
        if (k !== "keeper")
          share.push(
            term(v, d * (k === "primary" ? 100 - C.primary : -C.primary)),
          );
      });
      for (const [limit, bench] of [
        [restLimit(C), true],
        [C.run, false],
      ]) {
        if (t < limit || p.absent?.slice(t - limit, t + 1).some(Boolean))
          continue;
        const window = times.slice(t - limit, t + 1).flatMap((h) => bench ? play(h, i) : outfield(h, i));
        if (bench) rule(window, ">=", 1);
        else rule(window, "<=", limit, 10);
      }
    }
    if (!mins.length)
      fail(p.name + " has no approved role in these formations.");
    if (alt.length) rule(alt, "<=", C.cap, flexibleSecondaryCap(C) ? 120 : 0);
    if (p.dev && trial.length) {
      rule(trial, "<=", 1);
      rule(trial, ">=", 1, 2000);
    }
    if (share.length && C.favorPrimary !== false) rule(share, ">=", 0, 0.03);
    const target = minuteTarget(model, p), offset = minuteOffset(model, i);
    // Explicit absolute-error variables also let us penalize the largest
    // individual miss rather than simply shifting an overage to another player.
    const delta = "minuteError" + i;
    rule([...mins, term(delta, -1)], "<=", target - offset);
    rule([...mins, term(delta)], ">=", target - offset);
    rule([term(delta), term("maxMinuteError", -1)], "<=", 0);
    minuteCost.push(term(delta));
    if (C.mode === "Balanced") {
      cost.push(term(delta, 6));
      const step = S[0].end - S[0].start;
      rule(mins, ">=", Math.floor(target / step) * step - offset, 12);
      rule(mins, "<=", Math.ceil(target / step) * step - offset, 12);
    }
  }
  // For Custom and Equal, optimize minutes first, before tactical preferences.
  // Weight the largest miss to avoid one player's minutes absorbing the whole
  // team's shortfall. Balanced retains a softer blend with tactical goals.
  minuteCost.push(term("maxMinuteError", 2));
  if (C.mode === "Balanced") cost.push(term("maxMinuteError", 12));
  const priority = C.mode !== "Balanced" && !diagnostic;
  function run(objective, seconds, extra = []) {
    const lp = [
      "Minimize",
      " obj: " + expr(objective),
      "Subject To",
      ...rules,
      ...extra,
      "Binary",
      ...binary,
      "End",
    ].join("\n");
    return highs.solve(lp, {
      output_flag: false,
      time_limit: seconds,
      mip_rel_gap: priority ? 0 : 0.015,
    });
  }
  const extract = (result) =>
    S.map((s, t) =>
      s.roles.map((r, j) =>
        ids.find((i) => result.Columns?.[X[t][i][j]]?.Primal > 0.5),
      ),
    );
  const minuteScore = (rows) => {
    const gaps = P.map((p, i) =>
      Math.abs(
        minuteTarget(model, p) - minuteOffset(model, i) -
          S.reduce(
            (a, s, t) => a + (rows[t].includes(i) ? s.end - s.start : 0),
            0,
          ),
      ),
    );
    return gaps.reduce((a, x) => a + x, 0) + 2 * Math.max(0, ...gaps);
  };
  let result = run(
    priority
      ? minuteCost
      : cost.concat(
          C.mode === "Balanced"
            ? []
            : minuteCost.map(([v, k]) => term(v, k * 50)),
        ),
    diagnostic ? 3 : priority ? 8 : 12,
  );
  // Keep the first stage's valid incumbent if the tactical tie-breaker
  // times out or returns no feasible assignment.
  if (priority && result.Status !== "Infeasible") {
    const first = extract(result);
    if (!hardIssues(model, first).length) {
      const score = minuteScore(first);
      try {
        const second = run(cost, 8, [
          " cMinutePriority: " + expr(minuteCost) + " <= " + (score + 0.00001),
        ]);
        const candidate = extract(second);
        if (
          !hardIssues(model, candidate).length &&
          minuteScore(candidate) <= score + 0.0001
        )
          result = second;
      } catch {
        /* the first-stage plan remains valid */
      }
    }
  }
  if (result.Status === "Infeasible") {
    if (
      !diagnostic &&
      (restLimit(C) < S.length || rotationPreferences(C).requireBothHalves)
    ) {
      let relaxed;
      try {
        relaxed = solve(
          {
            ...model,
            settings: {
              ...C,
              allowConsecutiveRests: true,
              rest: S.length,
              requireBothHalves: false,
            },
          },
          highs,
          true,
        );
      } catch {}
      if (relaxed) {
        const conflicts = hardIssues(model, relaxed).filter(
          (x) => x.key.startsWith("rest-") || x.key.startsWith("half-"),
        );
        if (conflicts.length)
          fail(
            "No plan satisfies all mandatory rotation rules. A diagnostic lineup would have these conflicts (it was not applied):\n" +
              conflicts
                .slice(0, 5)
                .map((x) => x.message)
                .join("\n") +
              (conflicts.length > 5
                ? "\nOther players also have conflicts."
                : "") +
              "\nTry approving another position, adjusting keeper assignments or locks, or explicitly allowing longer rests.",
          );
      }
    }
    const hasMidHalfHandoff = S.some((s, t) => t > 0 && kitHandoff(C, s, total));
    const keeperHint = hasMidHalfHandoff
      ? "Mid-half goalkeeper changes require a bench shift before entering and after leaving goal. "
      : C.keeper === "Halves" && C.halves !== 1
        ? "Goalkeepers may switch directly at halftime without a bench shift. "
        : "";
    fail(
      "No legal plan with these settings. " + keeperHint +
      "Check keeper eligibility, approved outfield positions, locked shifts and the secondary-shift limit. Try approving another role or adjusting the rotation rules.",
    );
  }
  const rows = extract(result);
  const invalid = hardIssues(model, rows);
  if (invalid.length)
    fail(
      (result.Status === "Optimal"
        ? "The planner returned an invalid assignment."
        : "No valid plan found within the search time.") +
        "\n" +
        invalid
          .slice(0, 4)
          .map((x) => x.message)
          .join("\n") +
        "\nCheck approved roles, keeper assignments and locks, or adjust rotation rules.",
    );
  return rows;
}
