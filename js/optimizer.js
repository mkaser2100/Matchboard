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
export function keeperChangeAllowed(c, s, total) {
  if (c.keeper !== "Halves") return c.keeper === "Flexible";
  const key = s.start < total / 2 ? "firstGK" : "secondGK";
  return (
    s.start === total / 2 ||
    (c[key + "Relief"] >= 0 && s.start === c[key + "At"])
  );
}
export function requiredKeeper(c, s, total) {
  if (c.keeper === "Flexible") return -1;
  if (c.keeper === "Full game") return c.firstGK ?? -1;
  const key = s.start < total / 2 ? "firstGK" : "secondGK";
  if (c[key + "Relief"] >= 0 && s.start >= c[key + "At"])
    return c[key + "Relief"];
  return c[key] ?? -1;
}
export function solve(model, highs) {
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
    S.some((s) => s.start < total / 2 && s.end > total / 2)
  )
    fail(
      "A shift crosses halftime. Choose Flexible keepers or use shifts that end at halftime.",
    );
  if (C.keeper === "Halves")
    for (const key of ["firstGK", "secondGK"]) {
      if (!(C[key + "Relief"] >= 0)) continue;
      const at = C[key + "At"],
        start = key === "firstGK" ? 0 : total / 2;
      if (!(
        at > start &&
        at < start + total / 2 &&
        S.some((s) => s.start === at)
      ))
        fail("Choose a handoff shift within the half.");
      if (!(C[key] >= 0) || C[key] === C[key + "Relief"])
        fail("Select two different keepers for a split half.");
    }
  const cost = [],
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
    rules.push(" c" + rules.length + ": " + expr(list) + " " + op + " " + rhs);
  }
  const X = S.map((s, t) =>
    P.map((p, i) =>
      s.roles.map((r, j) => {
        const k = kind(p, r);
        if (k === "invalid") return null;
        const v = "x" + t + "_" + i + "_" + j;
        binary.push(v);
        const back = C.backups && s.backups[j].includes(i);
        cost.push(term(v, 1 + (k === "secondary" ? 8 : 0) + (back ? 0 : 3)));
        return v;
      }),
    ),
  );
  const play = (t, i) => X[t][i].filter(Boolean).map((v) => term(v));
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
        C.subs,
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
  for (const [i, p] of P.entries()) {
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
        [C.rest, true],
        [C.run, false],
      ]) {
        if (t < limit) continue;
        const window = times.slice(t - limit, t + 1).flatMap((h) => play(h, i));
        if (bench) rule(window, ">=", 1, 45);
        else rule(window, "<=", limit, 10);
      }
    }
    if (!mins.length)
      fail(p.name + " has no approved role in these formations.");
    if (alt.length) rule(alt, "<=", C.cap);
    if (p.dev) {
      if (!trial.length)
        fail(p.name + " needs #" + p.dev + " but it is unavailable.");
      rule(trial, "=", 1);
    }
    if (share.length) rule(share, ">=", 0, 0.03);
    const target = C.mode === "Custom" ? p.target : (total * n) / P.length;
    // Penalize large individual misses even when total absolute error ties.
    if (C.mode !== "Custom") {
      const step = S[0].end - S[0].start;
      rule(mins, ">=", Math.floor(target / step) * step, 12);
      rule(mins, "<=", Math.ceil(target / step) * step, 12);
    }
    for (const op of [">=", "<="])
      rule(mins, op, target, C.mode === "Balanced" ? 6 : 50);
  }
  const lp = [
    "Minimize",
    " obj: " + expr(cost),
    "Subject To",
    ...rules,
    "Binary",
    ...binary,
    "End",
  ].join("\n");
  const result = highs.solve(lp, {
    output_flag: false,
    time_limit: 8,
    mip_rel_gap: 0.015,
  });
  if (result.Status === "Infeasible")
    fail(
      "No legal plan. Check locked assignments, keeper coverage, the secondary limit and competing development requests. Try increasing the secondary limit or unlocking a shift.",
    );
  const rows = S.map((s, t) =>
    s.roles.map((r, j) =>
      ids.find((i) => result.Columns?.[X[t][i][j]]?.Primal > 0.5),
    ),
  );
  if (rows.some((row) => row.includes(undefined) || new Set(row).size !== n))
    fail(
      "No complete plan found within 8 seconds. Check coverage or relax a constraint.",
    );
  return rows;
}
