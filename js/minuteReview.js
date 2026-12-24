// Explain minute deviations using conservative, provable capacity bounds.
// No roster changes or solver relaxations are made here.
import { kind, minuteTarget, requiredKeeper, restLimit, flexibleSecondaryCap } from "./optimizer.js";

export const fmtMin = (value) =>
  Number((Math.abs(value) < 0.0001 ? 0 : value).toFixed(1)).toString();
export const signedMin = (value) =>
  (value > 0.0001 ? "+" : value < -0.0001 ? "−" : "") + fmtMin(Math.abs(value));

function capacity(m, player, roles) {
  const secondary = [];
  let minutes = 0;
  for (const s of m.shifts) {
    if (player.absent?.[m.shifts.indexOf(s)]) continue;
    const kinds = s.roles
      .filter((r) => roles.includes(r))
      .map((r) => kind(player, r));
    const duration = s.end - s.start;
    if (kinds.includes("primary") || kinds.includes("keeper"))
      minutes += duration;
    else if (kinds.includes("secondary") || kinds.includes("trial"))
      secondary.push(duration);
  }
  // Ignoring locks, keeper handoffs, competing assignments and the one-trial
  // limit can only overestimate capacity, so a deficit is still a valid proof.
  return (
    minutes +
    secondary
      .sort((a, b) => b - a)
      .slice(0, Math.max(0, flexibleSecondaryCap(m.settings) ? m.shifts.length : (m.settings.cap ?? m.shifts.length)))
      .reduce((a, b) => a + b, 0)
  );
}
function forcedMinutes(m, i) {
  const c = m.settings;
  return m.shifts.reduce((a, s, t) => {
    const pinned =
      s.locked || t < (c.from ?? 0) || (!t && c.start) || s.locks.includes(i);
    const forced =
      (pinned && s.ids.includes(i)) || requiredKeeper(c, s, m.total) === i;
    return a + (forced ? s.end - s.start : 0);
  }, 0);
}
function restMinimum(m, i) {
  const window = restLimit(m.settings) + 1;
  let lower = 0;
  for (let t = 0; t + window <= m.shifts.length; t += window) {
    if (m.players[i].absent?.slice(t, t + window).some(Boolean)) continue;
    lower += Math.min(
      ...m.shifts.slice(t, t + window).map((s) => s.end - s.start),
    );
  }
  return lower;
}

export function minuteReview(m, rows, totals) {
  const P = m.players,
    S = m.shifts,
    custom = m.settings.mode === "Custom";
  const target = P.map((p) => minuteTarget(m, p));
  const saved = P.map((p) => Number(p.target || 0));
  const inactive = !custom && saved.some((x) => x > 0);
  const allSaved = inactive && saved.every((x) => x > 0);
  const reference = allSaved ? saved : target;
  const roles = [...new Set(S.flatMap((s) => s.roles))].sort((a, b) => a - b);
  const step = Math.max(0, ...S.map((s) => s.end - s.start));
  // Whole-shift totals can make an otherwise sensible target unattainable.
  const possibleTotals = S.reduce(
    (values, s) => {
      const duration = Math.round(s.end * 60) - Math.round(s.start * 60);
      return new Set([...values, ...[...values].map((v) => v + duration)]);
    },
    new Set([0]),
  );
  const achievable = S.every((s) => Math.abs(s.end - s.start - step) < 1e-8)
    ? Array.from({ length: S.length + 1 }, (_, i) => i * step)
    : [...possibleTotals].map((v) => v / 60).sort((a, b) => a - b);
  const comparison = P.map((p, i) => {
    const actual = totals[i],
      goal = target[i],
      delta = actual - goal;
    const savedDelta = actual - saved[i];
    const severity =
      Math.abs(delta) < 0.001
        ? "met"
        : Math.abs(delta) > step + 0.001
          ? "major"
          : !custom && Math.abs(delta) <= step / 2 + 0.001
            ? "near"
            : "miss";
    const reasons = [];
    if (m.liveCredit && Math.abs(delta) > 0.001)
      reasons.push("Replanning includes the recorded match log and projects the current lineup until the next handoff. Earlier shifts cannot be regenerated.");
    if (!m.liveCredit && delta > 0.001) {
      const fixed = forcedMinutes(m, i),
        rest = restMinimum(m, i);
      if (fixed > goal + 0.001)
        reasons.push(
          "At least " +
            fmtMin(fixed) +
            " min are fixed by lineup locks, preserved shifts or keeper assignments.",
        );
      if (rest > goal + 0.001)
        reasons.push(
          "The bench-rest limit requires at least " + fmtMin(rest) + " min.",
        );
    }
    if (!m.liveCredit && delta < -0.001) {
      const upper = capacity(m, p, roles);
      if (upper < goal - 0.001)
        reasons.push(
          "Approved roles and applicable position limits allow at most " +
            fmtMin(upper) +
            " min.",
        );
    }
    if (
      !m.liveCredit && Math.abs(delta) > 0.001 &&
      !achievable.some((v) => Math.abs(v - goal) < 0.001)
    ) {
      const lower = achievable.filter((v) => v < goal).at(-1);
      const upper = achievable.find((v) => v > goal);
      const nearest = [lower, upper]
        .filter((v) => v !== undefined)
        .map(fmtMin)
        .join(" or ");
      reasons.push(
        "Whole shifts cannot total exactly " +
          fmtMin(goal) +
          " min. Nearby totals: " +
          nearest +
          " min (before other rules).",
      );
    }
    return {
      name: p.name,
      target: goal,
      actual,
      delta,
      saved: saved[i],
      savedDelta,
      severity,
      reasons,
    };
  });
  // Check individual positions and pairs: if even the most generous coverage
  // within the reference targets is insufficient, those targets cannot all hold.
  const groups = roles.flatMap((r, i) => [
    [r],
    ...roles.slice(i + 1).map((q) => [r, q]),
  ]);
  const deficits = groups
    .map((group) => {
      const required = S.reduce(
        (a, s) =>
          a +
          s.roles.filter((r) => group.includes(r)).length * (s.end - s.start),
        0,
      );
      const eligible = P.map((p, i) => ({
        i,
        name: p.name,
        capacity: capacity(m, p, group),
      })).filter((p) => p.capacity > 0);
      const available = eligible.reduce(
        (a, p) => a + Math.min(reference[p.i], p.capacity),
        0,
      );
      return {
        group,
        required,
        available,
        deficit: required - available,
        eligible,
      };
    })
    .filter((x) => x.deficit > 0.001);
  // Focus explanations on over-target players, not every possible role pair.
  const coverage = [];
  const included = new Set();
  for (const i of (m.liveCredit ? [] : P.map((_, i) => i)).sort(
    (a, b) => totals[b] - reference[b] - (totals[a] - reference[a]),
  )) {
    if (totals[i] <= reference[i] + 0.001) continue;
    const assigned = S.flatMap((s, t) =>
      s.roles.filter((_, j) => rows[t][j] === i),
    );
    const best = deficits
      .filter(
        (x) =>
          x.group.some((r) => assigned.includes(r)) &&
          x.eligible.some((p) => p.i === i),
      )
      .sort(
        (a, b) => b.deficit - a.deficit || a.group.length - b.group.length,
      )[0];
    if (!best) continue;
    const label = best.group.map((r) => "#" + r).join(" + ");
    if (included.has(label) || coverage.length < 4)
      comparison[i].reasons.push(
        "Limited " + label + " coverage; see the coverage warning.",
      );
    if (!included.has(label) && coverage.length < 4) {
      included.add(label);
      coverage.push({
        ...best,
        label,
        reference: allSaved ? "entered" : "active",
      });
    }
  }
  return {
    comparison,
    coverage,
    inactive,
    custom,
    step,
    savedBudget: saved.reduce((a, b) => a + b, 0),
    available: m.n * m.total,
  };
}

