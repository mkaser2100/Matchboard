// Read-only coaching diagnostics. The optimizer remains authoritative on hard rules.
import {
  kind,
  minuteOffset,
  hardIssues,
  substitutionGoal,
  rotationPreferences,
  requiredKeeper,
  flexibleSecondaryCap,
} from "./optimizer.js";
import { minuteReview, fmtMin, signedMin } from "./minuteReview.js";
const EPS = 0.001;
const roleAt = (s, row, i) => s.roles[row.indexOf(i)] || 0;
const gap = (x) => Math.abs(x) > EPS;
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

function trialReason(m, i, p, used) {
  const c = m.settings;
  const offered = m.shifts.filter((s) => s.roles.includes(p.dev));
  if (!offered.length) return "This position is not in the selected formation.";
  const available = offered.filter((s) => !p.absent?.[m.shifts.indexOf(s)]);
  if (!available.length)
    return "The player is unavailable for every shift offering this position.";
  const candidates = available.filter((s) => {
    const t = m.shifts.indexOf(s);
    const j = s.roles.indexOf(p.dev);
    if (s.locked || t < (c.from ?? 0) || (!t && c.start) || s.locks.includes(i))
      return s.ids[j] === i;
    return (
      requiredKeeper(c, s, m.total) !== i &&
      (!s.locks.includes(s.ids[j]) || s.ids[j] === i)
    );
  });
  if (!candidates.length)
    return "Every available opportunity is blocked by a fixed lineup, player lock or required keeper assignment.";
  if (!flexibleSecondaryCap(c) && c.cap === 0)
    return "The secondary/development shift limit is zero.";
  if (!flexibleSecondaryCap(c) && used >= c.cap)
    return "The secondary/development allowance is already used in this plan. A different assignment would be needed.";
  return "The exact cause is not established. Other assignments, mandatory rules or competing goals may limit this opportunity.";
}
function suggestion(issue) {
  const key = issue.key;
  if (key.startsWith("rest-"))
    return "Move the player onto the field during this rest streak, or review the rest limit.";
  if (key.startsWith("half-"))
    return "Schedule the player in an available shift in this half.";
  if (key.startsWith("keeper-"))
    return "Review keeper eligibility and the configured keeper handoff.";
  if (key.startsWith("lock-"))
    return "Check the fixed assignment or unlock an editable shift.";
  if (key.startsWith("absent-"))
    return "Replace this player with someone available, or correct availability.";
  if (key.startsWith("role-"))
    return "Use an approved position or update the player's profile if appropriate.";
  if (key.startsWith("cap-") || key.startsWith("trial-"))
    return "Review secondary/development assignments and the configured limit.";
  return "Fill every position with a different available player.";
}

export function review(m, rows) {
  const { players: P, shifts: S, settings: c } = m;
  const hard = hardIssues(m, rows);
  const rotation = [],
    positions = [],
    secondary = [],
    totals = [];
  let devGoals = 0,
    devMet = 0,
    primaryGoals = 0,
    primaryMet = 0;
  for (const [t, s] of S.entries()) {
    if (!t) continue;
    const row = rows[t],
      prev = rows[t - 1];
    const changes = row.filter((i) => P[i] && !prev.includes(i)).length;
    const goal = substitutionGoal(c, m.n, P.length);
    if (changes > goal)
      rotation.push({
        title: "Shift " + (t + 1) + " · substitutions",
        detail: changes + " players on; goal " + goal + " or fewer.",
        t,
      });
    if (c.continuity)
      for (const group of [
        [4, 5],
        [6, 8, 10],
      ]) {
        if (
          group.every(
            (r) => s.roles.includes(r) && S[t - 1].roles.includes(r),
          ) &&
          !group.some((r) =>
            group.includes(roleAt(S[t - 1], prev, row[s.roles.indexOf(r)])),
          )
        )
          rotation.push({
            title:
              "Shift " +
              (t + 1) +
              " · " +
              (group.length === 2 ? "center-back pair" : "midfield"),
            detail:
              "Entire unit changes together. Consider retaining one player for continuity.",
            t,
          });
      }
  }
  for (const [i, p] of P.entries()) {
    let min = 0,
      primary = 0,
      field = 0,
      trials = 0,
      alts = 0,
      on = 0,
      maxOn = 0,
      runStart = 0,
      maxStart = 0;

    S.forEach((s, t) => {
      const r = roleAt(s, rows[t], i),
        k = kind(p, r),
        d = s.end - s.start;
      if (r) min += d;
      if (r && r !== 1) field += d;
      if (k === "primary") primary += d;
      if (k === "trial") trials++;
      if (k === "secondary") alts++;
      if (r) {
        if (!on) runStart = t;
        on++;
        if (on > maxOn) {
          maxOn = on;
          maxStart = runStart;
        }
      } else on = 0;
    });
    min += minuteOffset(m, i);
    totals.push(min);
    const available = S.some((_, t) => !p.absent?.[t]);
    if (p.dev && available) {
      devGoals++;
      if (trials === 1) devMet++;
      if (!trials)
        positions.push({
          i,
          title: p.name + " · development #" + p.dev,
          detail: "0 / 1 shift. " + trialReason(m, i, p, alts + trials),
        });
    }
    if (c.favorPrimary !== false && field && c.primary > 0) {
      primaryGoals++;
      const percent = (primary * 100) / field;
      if (percent + EPS >= c.primary) primaryMet++;
      else
        positions.push({
          i,
          title: p.name + " · primary position",
          detail:
            Math.round(percent) +
            "% of outfield time vs " +
            c.primary +
            "% goal. Keeper minutes are excluded. Exact cause not established. Consider more shifts in the primary role or review the goal.",
        });
    }
    if (flexibleSecondaryCap(c) && alts + trials > c.cap)
      positions.push({
        i,
        title: p.name + " · secondary/development limit",
        detail:
          plural(alts + trials, "shift") +
          " used vs goal " +
          c.cap +
          ". This mode treats the limit as a preference.",
      });
    const secondaryRoles = [...new Set(S.flatMap((s) => s.roles))].filter(
      (r) => kind(p, r) === "secondary",
    );
    const configured = [p.alt, p.alt2].filter(
      (r) => r && kind(p, r) === "secondary",
    );
    if (available && configured.length && !alts) {
      const cause = !secondaryRoles.length
        ? "Those positions are not in this formation."
        : !flexibleSecondaryCap(c) && c.cap === 0
          ? "The secondary/development limit is zero."
          : !flexibleSecondaryCap(c) && trials >= c.cap
            ? "The combined allowance is used by development shifts."
            : "No minimum is required; the precise reason for the allocation is not established.";
      secondary.push({
        i,
        title: p.name,
        detail:
          "No secondary shifts at " +
          (secondaryRoles.length ? secondaryRoles : configured)
            .map((r) => "#" + r)
            .join(" / ") +
          ". " +
          cause,
      });
    }
    if (maxOn > c.run)
      rotation.push({
        i,
        t: maxStart,
        title: p.name + " · playing streak",
        detail:
          plural(maxOn, "consecutive shift") +
          " on; goal " +
          c.run +
          ". Consider a rest where coverage allows.",
      });
    if (available && min < EPS)
      rotation.push({
        i,
        title: p.name + " · no playing time",
        detail:
          "No scheduled minutes despite some availability. Review positions and available shifts.",
      });
  }
  const minutes = minuteReview(m, rows, totals);
  return {
    hard,
    errors: hard.map((x) => x.message),
    notes: [...positions, ...rotation].map((x) => x.title + " · " + x.detail),
    totals,
    minutes,
    positions,
    rotation,
    secondary,
    devGoals,
    devMet,
    primaryGoals,
    primaryMet,
  };
}

export function renderReview(m, report, esc, clock) {
  const {
    hard,
    minutes,
    positions,
    rotation,
    secondary,
    devGoals,
    devMet,
    primaryGoals,
    primaryMet,
  } = report;
  const {
    comparison,
    coverage,
    inactive,
    custom,
    savedBudget,
    available,
    step,
  } = minutes;
  const misses = comparison
    .map((p, i) => ({ ...p, i }))
    .filter((p) => gap(p.delta));
  const entries = comparison
    .map((p, i) => ({ ...p, i }))
    .filter(
      (p) => gap(p.delta) || (inactive && p.saved > 0 && gap(p.savedDelta)),
    )
    .sort(
      (a, b) =>
        Math.abs(b.delta) - Math.abs(a.delta) ||
        Math.abs(b.savedDelta) - Math.abs(a.savedDelta),
    );
  const major = misses.filter((p) => Math.abs(p.delta) > step + EPS);
  const largest = Math.max(0, ...misses.map((p) => Math.abs(p.delta)));
  const largestNames = misses
    .filter((p) => Math.abs(Math.abs(p.delta) - largest) < EPS)
    .map((p) => p.name);
  const budgetIssue = custom && gap(savedBudget - available);
  const minuteAttention =
    misses.length || inactive || budgetIssue || coverage.length;
  const allGood =
    !hard.length &&
    !misses.length &&
    !positions.length &&
    !rotation.length &&
    !budgetIssue;
  const tag = (str, tone) =>
    '<span class="pr-pill ' + tone + '">' + esc(str) + "</span>";
  const metric = (label, value, sub, tone) =>
    '<div class="pr-metric"><small>' +
    esc(label) +
    '</small><strong class="' +
    tone +
    '">' +
    esc(value) +
    "</strong>" +
    (sub ? "<small>" + esc(sub) + "</small>" : "") +
    "</div>";
  const section = (id, title, status, tone, open, body) =>
    '<details class="pr-section" id="' +
    id +
    '" ' +
    (open ? "open" : "") +
    "><summary><span>" +
    esc(title) +
    "</span>" +
    tag(status, tone) +
    '</summary><div class="pr-body">' +
    body +
    "</div></details>";
  const jump = (i, t) =>
    Number.isInteger(t) && m.shifts[t]
      ? '<button type="button" class="pr-jump" data-review-jump="' +
        (Number.isInteger(i) ? i : "shift") +
        "," +
        t +
        '">View ' +
        esc(clock(m.shifts[t].start)) +
        " shift →</button>"
      : "";
  const card = (title, detail, extra = "") =>
    '<div class="pr-item"><strong>' +
    esc(title) +
    "</strong><p>" +
    esc(detail) +
    "</p>" +
    extra +
    "</div>";
  const rules = hard.length
    ? hard
        .map((issue) => {
          const [i, t] = issue.cells[0] || [];
          const fallback = /^(?:lineup|keeper|keeper-change)-(\d+)$/.exec(
            issue.key,
          );
          return card(
            issue.message,
            suggestion(issue),
            jump(i, t ?? (fallback ? +fallback[1] : undefined)),
          );
        })
        .join("")
    : '<p class="pr-ok">✓ All mandatory checks passed: lineup size, availability, approved roles, keeper assignments, locks, rest limit' +
      (rotationPreferences(m.settings).requireBothHalves
        ? ", participation in each available half"
        : "") +
      ", and applicable secondary/development limits.</p>";
  let minuteBody = "";
  if (inactive)
    minuteBody += card(
      "Saved targets are not active",
      "" +
        m.settings.mode +
        " uses calculated targets based on available players" +
        (m.settings.mode === "Balanced"
          ? " and any playing-time preferences"
          : "") +
        ". Choose Custom to use entered targets. Saved differences are shown separately." +
        (gap(savedBudget - available)
          ? " Entered targets total " +
            fmtMin(savedBudget) +
            " / " +
            fmtMin(available) +
            " min. Adjust this budget before switching to Custom."
          : ""),
    );
  if (budgetIssue)
    minuteBody += card(
      "Target budget mismatch",
      "Entered targets total " +
        fmtMin(savedBudget) +
        " / " +
        fmtMin(available) +
        " min. " +
        (savedBudget > available ? "Reduce " : "Add ") +
        fmtMin(Math.abs(savedBudget - available)) +
        " min in Profiles & rules.",
    );
  if (coverage.length)
    minuteBody +=
      '<div class="pr-coverage"><strong>Position coverage limits</strong>' +
      coverage
        .map(
          (c) =>
            "<p><b>" +
            esc(c.label) +
            ":</b> needs " +
            fmtMin(c.required) +
            " min; up to " +
            fmtMin(c.available) +
            " min within " +
            esc(c.reference) +
            " targets (" +
            esc(c.eligible.map((p) => p.name).join(", ")) +
            "). At least " +
            fmtMin(c.deficit) +
            " extra min needed across this group.</p>",
        )
        .join("") +
      "<small>Consider approving more cover or adjusting targets. These are coverage bounds, not proof of why a specific player was chosen.</small></div>";
  if (entries.length)
    minuteBody +=
      '<div class="pr-minute-list">' +
      entries
        .map(
          (p) =>
            '<div class="pr-item" data-review-player="' +
            p.i +
            '" tabindex="-1"><div class="pr-player-line"><div class="pr-player-head"><strong>' +
            esc(p.name) +
            "</strong>" +
            tag(
              signedMin(p.delta) + " min",
              p.severity === "major" ? "bad" : gap(p.delta) ? "warn" : "good",
            ) +
            '</div><div class="pr-minute-values"><span>Target <b>' +
            fmtMin(p.target) +
            "</b></span><span>Plan <b>" +
            fmtMin(p.actual) +
            "</b></span>" +
            (inactive && p.saved > 0
              ? "<span>Saved <b>" +
                fmtMin(p.saved) +
                "</b> (" +
                signedMin(p.savedDelta) +
                ")</span>"
              : "") +
            "</div></div>" +
            (p.reasons.length
              ? "<p>" +
                esc(
                  p.reasons.join(" ") +
                    (p.severity === "major" &&
                    p.reasons.every((reason) =>
                      reason.startsWith("Whole shifts"),
                    )
                      ? " Shift rounding alone does not explain this gap; the exact cause is not established."
                      : ""),
                ) +
                "</p>"
              : gap(p.delta)
                ? "<p>Exact cause not established. Other coverage, locks, rotation rules or competing goals may affect the result.</p>"
                : "") +
            "</div>",
        )
        .join("") +
      "</div>";
  else
    minuteBody += '<p class="pr-ok">✓ All active minute targets are met.</p>';
  if (m.liveCredit)
    minuteBody +=
      '<p class="pr-muted">Projected minutes include the match log and current lineup until the next handoff.</p>';
  if (misses.length)
    minuteBody +=
      '<p class="pr-muted">Targets are planning goals, not hard limits. Review approved positions, fixed shifts and the target budget before rebuilding.</p>';
  const positionBody =
    (positions.length
      ? positions.map((p) => card(p.title, p.detail)).join("")
      : '<p class="pr-ok">✓ No missed primary or development goals.</p>') +
    '<p class="pr-muted">Primary: ' +
    primaryMet +
    " / " +
    primaryGoals +
    " applicable goals · Development: " +
    devMet +
    " / " +
    devGoals +
    " goals (one shift each).</p>" +
    (secondary.length
      ? '<details class="pr-secondary"><summary>' +
        plural(secondary.length, "player") +
        ' without secondary exposure</summary><p class="pr-muted">Secondary positions are permitted, not guaranteed. No minimum is currently required. Development counts toward the combined limit.</p>' +
        secondary.map((p) => card(p.title, p.detail)).join("") +
        "</details>"
      : "") +
    (m.liveCredit
      ? '<p class="pr-muted">Position and rotation details describe shift assignments, not recorded role minutes.</p>'
      : "");
  const rotationBody = rotation.length
    ? rotation.map((p) => card(p.title, p.detail, jump(p.i, p.t))).join("")
    : '<p class="pr-ok">✓ No rotation preference exceptions.</p>';
  return (
    '<section class="plan-review" id="planReview" aria-label="Plan review"><div class="pr-heading"><h3>Plan review</h3>' +
    tag(m.settings.mode + " mode", "neutral") +
    '</div><p class="pr-match">' +
    m.n +
    "v" +
    m.n +
    " · " +
    fmtMin(m.total) +
    " min · " +
    plural(m.shifts.length, "shift") +
    " · " +
    plural(m.players.length, "player") +
    "</p>" +
    '<div class="pr-metrics">' +
    metric(
      "Rule conflicts",
      String(hard.length),
      hard.length ? "Must fix before applying" : "Mandatory rules met",
      hard.length ? "bad" : "good",
    ) +
    (allGood
      ? metric(
          "Targets met",
          comparison.length + " / " + comparison.length,
          "Active minute targets",
          "good",
        ) +
        metric(
          "Development goals",
          devMet + " / " + devGoals,
          devGoals ? "One shift each" : "None configured",
          "good",
        )
      : metric(
          "Within one shift",
          comparison.length - major.length + " / " + comparison.length,
          plural(major.length, "player") + " farther off",
          major.length ? "warn" : "good",
        ) +
        metric(
          "Largest minute gap",
          fmtMin(largest) + " min",
          largestNames.slice(0, 2).join(", ") +
            (largestNames.length > 2 ? " +" + (largestNames.length - 2) : ""),
          largest > step + EPS ? "bad" : largest > EPS ? "warn" : "good",
        )) +
    "</div>" +
    section(
      "review-rules",
      "Mandatory rules",
      hard.length ? plural(hard.length, "conflict") : "Passed",
      hard.length ? "bad" : "good",
      hard.length > 0,
      rules,
    ) +
    section(
      "review-minutes",
      "Playing time targets",
      misses.length
        ? plural(misses.length, "difference")
        : inactive
          ? "Saved targets inactive"
          : budgetIssue
            ? "Budget mismatch"
            : "Met",
      misses.length || inactive || budgetIssue ? "warn" : "good",
      !!minuteAttention,
      minuteBody,
    ) +
    section(
      "review-positions",
      "Position & development goals",
      positions.length
        ? plural(positions.length, "exception")
        : secondary.length
          ? "Goals met · " + secondary.length + " no secondary"
          : "Met",
      positions.length ? "warn" : "good",
      positions.length > 0,
      positionBody,
    ) +
    section(
      "review-rotation",
      "Rotation preferences",
      rotation.length ? plural(rotation.length, "exception") : "Met",
      rotation.length ? "warn" : "good",
      rotation.length > 0,
      rotationBody,
    ) +
    "</section>"
  );
}
