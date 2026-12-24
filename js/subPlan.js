import { screens, clock, state, modal, $, esc, roleFor } from "./shared.js";
import { model, panel, profileForm, automaticStart } from "./playerProfiles.js";
import {
  kind,
  minuteOffset,
  hardIssues,
  restLimit,
  substitutionGoal,
  rotationPreferences,
} from "./optimizer.js";
import { minuteReview, fmtMin, signedMin } from "./minuteReview.js";
import { change } from "./supabase.js";
let worker;
let draft = null;
const signature = () => JSON.stringify(model());
export const hasDraft = () => !!activeDraft();
function activeDraft() {
  if (!draft || draft.game !== state.game) return null;
  if (draft.base !== signature()) draft = null;
  return draft;
}

modal.addEventListener("close", () => {
  modal.classList.remove("planner");
  worker?.terminate();
  worker = null;
});
export function setup() {
  profileForm(generate);
}
function showGrid() {
  modal.close();
  document.querySelector('[data-action="subTab"]')?.click();
}
function generate(m) {
  if (!m) {
    modal.close();
    screens.grid();
    return;
  }
  const game = state.game,
    base = signature();
  const box = $("#problem");
  const error = (msg) => {
    worker?.terminate();
    worker = null;
    box.textContent = msg;
    // Offer manual editing only when it helps recover from a failed plan.
    const inspect = document.createElement("button");
    inspect.type = "button";
    inspect.textContent = "Review shifts and locks";
    inspect.onclick = () => {
      modal.close();
      screens.grid();
    };
    box.append(document.createElement("br"), inspect);
    $("#profiles")
      ?.querySelectorAll("input,select,button")
      .forEach((el) => (el.disabled = false));
  };
  worker = new Worker(
    new URL("./solveWorker.js?v=competitive-fix1", import.meta.url),
    {
      type: "module",
    },
  );
  worker.onerror = () =>
    error(
      "Planner unavailable. Check the worker and HiGHS files in your deployment.",
    );
  worker.onmessage = ({ data }) => {
    if (data.error) return error(data.error);
    worker.terminate();
    worker = null;
    if (state.game !== game || signature() !== base)
      return error("Game changed. Generate a new preview.");
    draft = { game, base, rows: data.rows, model: structuredClone(m) };
    showGrid();
  };
  box.textContent = m.settings.from ? "Planning remaining shifts…" : "Planning all shifts…";
  $("#profiles")
    .querySelectorAll("input,select,button")
    .forEach((el) => (el.disabled = true));
  worker.postMessage(m);
}
function apply(rows) {
  const from = automaticStart(state.game);
  state.game.unplanned = false;
  const shifts = state.game.shifts;
  for (const [t, ids] of rows.entries()) {
    if (t < from) continue;
    const slots = shifts[t].slots;
    const before = slots.map((p) => p.id);
    for (const [j, p] of slots.entries()) {
      if (before[j] !== ids[j]) p.id = ids[j];
      p.subs = p.subs.filter((id) => !ids.includes(id));
    }
  }
  change();
}
const getRole = (s, ids, i) => s.roles[ids.indexOf(i)] || 0;
export function review(m, rows) {
  const hard = hardIssues(m, rows);
  const errors = hard.map((x) => x.message),
    notes = [],
    totals = [];
  const { players: P, settings: c, shifts: S } = m;
  for (const [t, s] of S.entries()) {
    const row = rows[t],
      prev = rows[t - 1];
    if (t) {
      if (
        row.filter((i) => !prev.includes(i)).length >
        substitutionGoal(c, m.n, P.length)
      )
        notes.push("Shift " + (t + 1) + " exceeds the substitution goal.");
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
              group.includes(getRole(S[t - 1], prev, row[s.roles.indexOf(r)])),
            )
          )
            notes.push(
              "Shift " +
                (t + 1) +
                " changes the entire " +
                (group.length === 2 ? "center-back pair" : "midfield") +
                ".",
            );
        }
    }
  }
  for (const [i, p] of P.entries()) {
    let min = 0,
      primary = 0,
      field = 0,
      trial = 0,
      on = 0,
      maxOn = 0;
    S.forEach((s, t) => {
      const r = getRole(s, rows[t], i),
        k = kind(p, r),
        d = s.end - s.start;
      if (r) min += d;
      if (r && r !== 1) field += d;
      if (k === "primary") primary += d;
      if (k === "trial") trial++;
      maxOn = Math.max(maxOn, (on = r ? on + 1 : 0));
    });
    min += minuteOffset(m, i);
    totals.push(min);
    const issues = [];
    if (p.dev && !trial)
      issues.push("development at #" + p.dev + " not achieved");
    if (p.main !== 1 && field && primary * 100 < field * c.primary)
      issues.push(Math.round((primary * 100) / field) + "% primary");
    if (maxOn > c.run) issues.push(maxOn + " consecutive shifts on");
    if (!min) issues.push("no playing time");
    if (issues.length) notes.push(p.name + " · " + issues.join(", "));
  }
  return {
    errors,
    notes,
    totals,
    hard,
    minutes: minuteReview(m, rows, totals),
  };
}
export function matrix(proposed = null, m = model(), container = null) {
  const pending = activeDraft();
  if (pending) {
    proposed = pending.rows;
    m = pending.model;
  }
  const root = container || modal;
  const query = (selector) => root.querySelector(selector);
  const rows = proposed || m.shifts.map((s) => s.ids);
  const { errors, notes, hard, minutes } = review(m, rows);
  const { comparison, coverage, inactive, custom, savedBudget, available } =
    minutes;
  const missed = comparison.filter((p) => Math.abs(p.delta) > 0.001);
  const inactiveMisses = comparison.filter(
    (p) => inactive && p.saved > 0 && Math.abs(p.savedDelta) > 0.001,
  );
  const major = missed.filter((p) => p.severity === "major");
  const largest = Math.max(0, ...comparison.map((p) => Math.abs(p.delta)));
  const largestNames =
    largest > 0.001
      ? comparison
          .filter((p) => Math.abs(Math.abs(p.delta) - largest) < 0.001)
          .map((p) => p.name)
      : [];

  const summary =
    (m.liveCredit ? "<p>Projected minutes include recorded play plus the current lineup until the next planned handoff.</p>" : "") +
    '<section class="minute-review" aria-label="Playing time review">' +
    '<div class="row minute-review-heading"><strong>Playing time review</strong><span class="minute-mode">' +
    esc(m.settings.mode) +
    " mode</span></div>" +
    '<div class="minute-review-stats"><div><small>Within one shift</small><b>' +
    (comparison.length - major.length) +
    " / " +
    comparison.length +
    "</b></div><div><small>Largest difference</small><b>" +
    fmtMin(largest) +
    " min</b>" +
    (largestNames.length
      ? "<small>" +
        esc(largestNames.slice(0, 2).join(", ")) +
        (largestNames.length > 2
          ? " +" + (largestNames.length - 2) + " more"
          : "") +
        "</small>"
      : "") +
    "</div><div><small>More than one shift off</small><b>" +
    major.length +
    "</b></div></div>" +
    (inactive
      ? '<div class="minute-alert"><strong>Entered targets are inactive</strong><p>' +
        "This strategy uses the team average of " +
        fmtMin(available / comparison.length) +
        " min. Choose Custom in Profiles &amp; rules to use the saved targets." +
        (Math.abs(savedBudget - available) > 0.001
          ? " Entered targets total " +
            fmtMin(savedBudget) +
            " / " +
            fmtMin(available) +
            " min; " +
            (savedBudget > available ? "reduce" : "add") +
            " " +
            fmtMin(Math.abs(savedBudget - available)) +
            " min to use Custom."
          : "") +
        "</p></div>"
      : "") +
    (custom && Math.abs(savedBudget - available) > 0.001
      ? '<div class="minute-alert"><strong>Target budget does not match the game</strong><p>Targets total ' +
        fmtMin(savedBudget) +
        " / " +
        fmtMin(available) +
        " min. Adjust the targets in Profiles &amp; rules before generating a new plan.</p></div>"
      : "") +
    (coverage.length
      ? '<div class="minute-coverage"><strong>Position coverage limits</strong>' +
        coverage
          .map(
            (c) =>
              "<p><b>" +
              esc(c.label) +
              ":</b> needs " +
              fmtMin(c.required) +
              " min, but " +
              esc(c.eligible.map((p) => p.name).join(", ")) +
              " can provide at most " +
              fmtMin(c.available) +
              " min within the " +
              c.reference +
              " targets and approved roles. At least " +
              fmtMin(c.deficit) +
              " extra min are needed across this group.</p>",
          )
          .join("") +
        "<small>Approve additional cover, adjust the targets, or review the secondary-shift limit. The planner will never assign unapproved positions.</small></div>"
      : "") +
    (missed.length || inactiveMisses.length
      ? '<details class="minute-details"><summary>Why minutes differ</summary><ul>' +
        comparison
          .filter(
            (p) =>
              Math.abs(p.delta) > 0.001 ||
              (inactive && p.saved > 0 && Math.abs(p.savedDelta) > 0.001),
          )
          .sort(
            (a, b) =>
              Math.max(
                Math.abs(b.delta),
                inactive && b.saved > 0 ? Math.abs(b.savedDelta) : 0,
              ) -
              Math.max(
                Math.abs(a.delta),
                inactive && a.saved > 0 ? Math.abs(a.savedDelta) : 0,
              ),
          )
          .map(
            (p) =>
              "<li><b>" +
              esc(p.name) +
              "</b> · " +
              fmtMin(p.actual) +
              " / " +
              fmtMin(p.target) +
              " min (" +
              signedMin(p.delta) +
              ")" +
              (inactive && p.saved > 0
                ? " · saved " +
                  fmtMin(p.saved) +
                  " min (" +
                  signedMin(p.savedDelta) +
                  ")"
                : "") +
              (p.reasons.length
                ? "<small>" + esc(p.reasons.join(" ")) + "</small>"
                : "") +
              "</li>",
          )
          .join("") +
        "</ul><small>Targets are goals, not hard limits. Whole shifts, approved positions, goalkeeper selections, locks and mandatory rest rules can prevent exact targets. Other differences may reflect tactical trade-offs or search limits; a specific cause is not always proven.</small></details>"
      : "") +
    "</section>";
  const conflicts = new Map();
  for (const issue of hard)
    for (const [i, t] of issue.cells) {
      const key = i + "," + t;
      conflicts.set(key, [...(conflicts.get(key) || []), issue.message]);
    }
  const limit = restLimit(m.settings);
  const S = m.shifts;
  const label = (s, i) => s.locked || s.locks.includes(i);
  const render = container
    ? (_, html) => {
        container.innerHTML = html;
      }
    : panel;
  render(
    proposed ? "Review proposed plan" : "Sub plan",
    "<div class=row><button id=preferences>Profiles & rules</button>" +
      (proposed
        ? "<button id=applyPlan class=primary " +
          (errors.length ? "disabled" : "") +
          ">Use this plan</button><button id=discardPlan>Discard draft</button>"
        : "") +
      "</div>" +
      "<small>Tap a cell to edit or a time to lock a shift. </small>" +
      "<small>Mandatory: maximum " +
      limit +
      " consecutive rest" +
      (limit === 1 ? "" : "s") +
      (rotationPreferences(m.settings).requireBothHalves
        ? " · everyone plays in both halves"
        : "") +
      ". Red cells indicate conflicts.</small>" +
      '<div class="row key">' +
      ["primary", "secondary", "trial", "keeper", "bench", "invalid"]
        .map(
          (k) =>
            '<small class="' +
            k +
            '">' +
            (k === "trial" ? "★ Development" : k) +
            "</small>",
        )
        .join("") +
      "</div>" +
      `<div class=health><strong>${proposed ? "Draft · not applied" : "Current plan"}</strong>
      <button type=button id=showGaps>${missed.length} target gaps</button>
      <span>${hard.length ? hard.length + " rule conflicts" : "Mandatory rules met"}</span>
      <span>${m.players.filter((p, i) => p.dev && rows.some((ids, t) => getRole(S[t], ids, i) === p.dev)).length} / ${m.players.filter((p) => p.dev).length} development goals</span>
      ${major.length ? "<b>" + major.map((p) => esc(p.name) + " " + signedMin(p.delta) + " min").join(" · ") + "</b>" : ""}</div>` +
      "<div class=scroll><table><thead><tr><th>Player</th>" +
      S.map(
        (s, t) =>
          '<th><button data-time="' +
          t +
          '"' + (t < m.settings.from ? ' disabled title="Past or active shift"' : "") + '>' +
          (s.locked || t < m.settings.from ? "🔒 " : "") +
          clock(s.start) +
          "</button></th>",
      ).join("") +
      '<th class="minute-col">Target</th><th class="minute-col">Plan</th><th class="minute-col">Δ min</th></tr></thead><tbody>' +
      m.players
        .map(
          (p, i) =>
            "<tr><th>" +
            esc(p.name) +
            "</th>" +
            S.map((s, t) => {
              if (p.absent?.[t]) return "<td><small>Unavailable</small></td>";
              const r = getRole(s, rows[t], i),
                k = kind(p, r),
                reason = conflicts.get(i + "," + t);
              return (
                '<td><button data-cell="' +
                i +
                "," +
                t +
                '"' + (t < m.settings.from ? " disabled" : "") + ' title="' +
                esc(p.name) +
                " · " +
                (r ? esc(roleFor(r, state.game.shifts[t])) : "Bench") +
                (reason ? " · " + esc(reason.join(" ")) : "") +
                '" class="' +
                k +
                (reason ? " rule-conflict" : "") +
                '">' +
                (label(s, i) || t < m.settings.from ? "🔒" : "") +
                (k === "trial" ? "★" : "") +
                (r || "—") +
                "</button></td>"
              );
            }).join("") +
            '<td class="minute-col">' +
            fmtMin(comparison[i].target) +
            (inactive && comparison[i].saved > 0
              ? "<small>Saved " + fmtMin(comparison[i].saved) + "</small>"
              : "") +
            '</td><td class="minute-col planned-total">' +
            fmtMin(comparison[i].actual) +
            '</td><td class="minute-col"><span class="minute-delta ' +
            comparison[i].severity +
            '" title="Planned minus active target">' +
            signedMin(comparison[i].delta) +
            "</span>" +
            (inactive && comparison[i].saved > 0
              ? "<small>Saved " +
                signedMin(comparison[i].savedDelta) +
                "</small>"
              : "") +
            "</td></tr>",
        )
        .join("") +
      "</tbody></table></div>" +
      "<details id=minuteDetails><summary>Playing time review · " +
      esc(m.settings.mode) +
      " · " +
      missed.length +
      " differences</summary>" +
      summary +
      "</details>" +
      "<div role=alert id=gridError>" +
      (errors.length ? "<strong>Mandatory rule conflicts</strong><br>" : "") +
      errors.map(esc).join("<br>") +
      "</div>" +
      (notes.length
        ? "<p>Review these preferences</p>" + notes.map(esc).join("<br>")
        : "") +
      (proposed
        ? "<p>Draft only. Use this plan to replace your shifts, then Save to sync.</p>"
        : ""),
  );
  if (container) {
    const actions = container.firstElementChild;
    actions.classList.add("draftActions");
    if (proposed)
      actions.insertAdjacentHTML(
        "beforeend",
        "<small>Use this plan, then Save to sync.</small>",
      );
    const detail = query("#minuteDetails");
    detail.before(query(".key"));
  }
  query(".scroll tbody")
    .querySelectorAll("tr")
    .forEach((tr, i) => {
      const delta = tr.querySelector(".minute-delta");
      if (!delta || Math.abs(comparison[i].delta) < 0.001) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "gapLink";
      button.setAttribute(
        "aria-label",
        "Review minutes for " + m.players[i].name,
      );
      delta.replaceWith(button);
      button.append(delta);
      button.onclick = () => {
        query("#showGaps").click();
        const entry = [...root.querySelectorAll(".minute-details li")].find(
          (el) => el.querySelector("b")?.textContent === m.players[i].name,
        );
        if (entry) {
          entry.scrollIntoView({ block: "center" });
          entry.tabIndex = -1;
          entry.focus({ preventScroll: true });
        }
      };
    });
  const mid = S.findIndex((s) => s.start >= m.total / 2);
  if (mid > 0 && m.settings.halves !== 1)
    query(".scroll table")
      .querySelectorAll("tr")
      .forEach((tr) => tr.children[mid + 1]?.classList.add("halfBreak"));
  query("#showGaps").onclick = () => {
    const details = query("#minuteDetails");
    details.open = true;
    details.querySelectorAll("details").forEach((d) => (d.open = true));
    details.scrollIntoView({ block: "center" });
  };
  query("#preferences").onclick = container
    ? () => $('[data-action="rotate"]').click()
    : setup;
  if (proposed) {
    query("#discardPlan").onclick = () => {
      draft = null;

      if (!container) matrix(null, model(), container);
      else document.querySelector("[data-action=lineup]").click();
    };
    query("#applyPlan").onclick = () => {
      if (!pending || activeDraft() !== pending)
        return matrix(null, model(), container);
      if (hardIssues(m, rows).length) return;
      for (const [t, s] of m.shifts.entries()) {
        if (t < automaticStart(state.game)) continue;
        state.game.shifts[t].locked = s.locked;
        state.game.shifts[t].locks = [...s.locks];
      }
      draft = null;
      apply(rows);
      if (modal.open) modal.close();
      if (container) window.scrollTo(0, 0);
    };
  }
  function rerender() {
    if (container) {
      if (modal.open) modal.close();
      matrix(null, model(), container);
      return;
    }
    matrix(proposed, m);
  }
  (container || modal).querySelectorAll("[data-time]").forEach(
    (b) =>
      (b.onclick = () => {
        const t = +b.dataset.time;
        if (t < automaticStart(state.game)) return rerender();
        if (proposed) {
          S[t].locked = !S[t].locked;
          if (S[t].locked) S[t].ids = [...rows[t]];
          rerender();
          return;
        }
        state.game.shifts[t].locked = S[t].locked = !S[t].locked;
        change();
        rerender();
      }),
  );
  (container || modal).querySelectorAll("[data-cell]").forEach(
    (b) =>
      (b.onclick = () => {
        const [i, t] = b.dataset.cell.split(",").map(Number),
          s = S[t],
          p = m.players[i],
          row = rows[t],
          old = row.indexOf(i);
        if (t < automaticStart(state.game)) return rerender();
        const locked =
          label(s, i) ||
          (proposed && (t < m.settings.from || (!t && m.settings.start)));
        const targets = s.roles
          .map((r, j) => [r, j])
          .filter(
            ([r, j]) =>
              j === old ||
              (!label(s, row[j]) &&
                kind(p, r) !== "invalid" &&
                (old < 0 ||
                  kind(m.players[row[j]], s.roles[old]) !== "invalid")),
          );
        const bench =
          old < 0
            ? []
            : m.players.flatMap((q, j) =>
                !q.absent?.[t] &&
                !row.includes(j) &&
                !label(s, j) &&
                kind(q, s.roles[old]) !== "invalid"
                  ? [
                      '<option value="b' +
                        j +
                        '">Bench · bring on ' +
                        esc(q.name) +
                        "</option>",
                    ]
                  : [],
              );
        panel(
          esc(p.name) + " · " + clock(s.start),
          "<p>" +
            (old < 0
              ? "Bench"
              : "#" +
                s.roles[old] +
                " " +
                esc(roleFor(s.roles[old], state.game.shifts[t]))) +
            "</p>" +
            (!s.locked &&
            !(proposed && (t < m.settings.from || (!t && m.settings.start)))
              ? "<button id=lockCell>" +
                (locked ? "Unlock" : "Lock") +
                " assignment</button>"
              : "") +
            (locked
              ? "<p>Fixed assignment. Unlock it before editing.</p>"
              : '<label>Eligible swaps<select id=swap><option value="">Keep current assignment</option>' +
                targets
                  .filter(([, j]) => j !== old)
                  .map(
                    ([r, j]) =>
                      '<option value="' +
                      j +
                      '">#' +
                      r +
                      " · " +
                      esc(m.players[row[j]].name) +
                      "</option>",
                  )
                  .join("") +
                bench.join("") +
                "</select></label><button class=primary id=swapGo>Apply swap</button>") +
            " <button id=backGrid>Back to plan</button><div role=alert id=swapError></div>",
        );
        modal.querySelector("#backGrid").onclick = rerender;
        if (modal.querySelector("#lockCell"))
          modal.querySelector("#lockCell").onclick = () => {
            if (t < automaticStart(state.game)) return rerender();
            s.locks = locked ? s.locks.filter((x) => x !== i) : [...s.locks, i];
            if (proposed) s.ids = [...rows[t]];
            else {
              state.game.shifts[t].locks = s.locks;
              change();
            }
            rerender();
          };
        if (modal.querySelector("#swapGo"))
          modal.querySelector("#swapGo").onclick = () => {
            if (t < automaticStart(state.game)) return rerender();
            const v = modal.querySelector("#swap").value;
            if (!v) return rerender();
            const candidate = structuredClone(rows),
              a = candidate[t];
            if (v.startsWith("b")) a[old] = +v.slice(1);
            else {
              if (old >= 0) a[old] = a[+v];
              a[+v] = i;
            }
            const existing = new Set(hard.flatMap((x) => x.keys));
            const issues = hardIssues(m, candidate).filter((x) =>
              x.keys.some((k) => !existing.has(k)),
            );
            if (issues.length) {
              modal.querySelector("#swapError").textContent = issues
                .map((x) => x.message)
                .join(" ");
              return;
            }
            row.splice(0, row.length, ...a);
            if (!proposed) apply(rows);
            rerender();
          };
      }),
  );
}

