import { state, modal, $, esc, roleFor } from "./shared.js";
import { model, panel, profileForm } from "./playerProfiles.js";
import {
  kind,
  hardIssues,
  restLimit,
  substitutionGoal,
  rotationPreferences,
} from "./optimizer.js";
import { change } from "./supabase.js";
let worker;
modal.addEventListener("close", () => {
  modal.classList.remove("planner");
  worker?.terminate();
  worker = null;
});
export function setup() {
  profileForm(generate);
}
function generate(m) {
  if (!m) return matrix();
  const box = $("#problem");
  const error = (msg) => {
    worker?.terminate();
    worker = null;
    box.textContent =
      msg +
      "\nView shifts & locks to inspect conflicts in your current lineup.";
    $("#profiles")
      ?.querySelectorAll("input,select,button")
      .forEach((el) => (el.disabled = false));
  };
  worker = new Worker(
    new URL("./solveWorker.js?v=20261222-rotation3", import.meta.url),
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
    matrix(data.rows, m);
  };
  box.textContent = "Planning all shifts…";
  $("#profiles")
    .querySelectorAll("input,select,button")
    .forEach((el) => (el.disabled = true));
  worker.postMessage(m);
}
function apply(rows) {
  const shifts = state.game.shifts;
  for (const [t, ids] of rows.entries()) {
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
    totals.push(min);
    const issues = [];
    if (p.dev && !trial)
      issues.push("development at #" + p.dev + " not achieved");
    if (c.mode === "Custom" && p.target !== min)
      issues.push(min + " of " + p.target + " min");
    if (p.main !== 1 && field && primary * 100 < field * c.primary)
      issues.push(Math.round((primary * 100) / field) + "% primary");
    if (maxOn > c.run) issues.push(maxOn + " consecutive shifts on");
    if (!min) issues.push("no playing time");
    if (issues.length) notes.push(p.name + " · " + issues.join(", "));
  }
  return { errors, notes, totals, hard };
}
export function matrix(proposed = null, m = model(), container = null) {
  const rows = proposed || m.shifts.map((s) => s.ids);
  const { errors, notes, totals, hard } = review(m, rows);
  const conflicts = new Map();
  for (const issue of hard)
    for (const [i, t] of issue.cells) {
      const key = i + "," + t;
      conflicts.set(key, [...(conflicts.get(key) || []), issue.message]);
    }
  const limit = restLimit(m.settings);
  const S = m.shifts;
  const label = (s, i) => s.locked || s.locks.includes(i);
  const render = container ? (_, html) => { container.innerHTML = html; } : panel;
  render(
    proposed ? "Review proposed plan" : "Sub plan",
    "<div class=row><button id=preferences>Profiles & rules</button>" +
      (proposed
        ? "<button id=applyPlan class=primary " +
          (errors.length ? "disabled" : "") +
          ">Apply plan</button>"
        : "") +
      "</div>" +
      "<p>Tap a cell to edit or lock it. Tap a shift time to lock the whole shift. Times show minutes from kickoff.</p>" +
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
      "<div class=scroll><table><thead><tr><th>Player</th>" +
      S.map(
        (s, t) =>
          '<th><button data-time="' +
          t +
          '">' +
          (s.locked ? "🔒 " : "") +
          s.start +
          "′</button></th>",
      ).join("") +
      "<th>Min</th></tr></thead><tbody>" +
      m.players
        .map(
          (p, i) =>
            "<tr><th>" +
            esc(p.name) +
            "</th>" +
            S.map((s, t) => {
              const r = getRole(s, rows[t], i),
                k = kind(p, r),
                reason = conflicts.get(i + "," + t);
              return (
                '<td><button data-cell="' +
                i +
                "," +
                t +
                '" title="' +
                esc(p.name) +
                " · " +
                (r ? esc(roleFor(r, state.game.shifts[t])) : "Bench") +
                (reason ? " · " + esc(reason.join(" ")) : "") +
                '" class="' +
                k +
                (reason ? " rule-conflict" : "") +
                '">' +
                (label(s, i) ? "🔒" : "") +
                (k === "trial" ? "★" : "") +
                (r || "—") +
                "</button></td>"
              );
            }).join("") +
            "<td>" +
            totals[i] +
            "</td></tr>",
        )
        .join("") +
      "</tbody></table></div>" +
      "<div role=alert id=gridError>" +
      (errors.length ? "<strong>Mandatory rule conflicts</strong><br>" : "") +
      errors.map(esc).join("<br>") +
      "</div>" +
      (notes.length
        ? "<p>Review these preferences</p>" + notes.map(esc).join("<br>")
        : "") +
      (proposed
        ? "<p>Apply replaces the displayed shifts. Close to discard this preview. Profile settings are retained.</p>"
        : ""),
  );
  $("#preferences").onclick = container ? () => $('[data-action="rotate"]').click() : setup;
  if (proposed)
    $("#applyPlan").onclick = () => {
      apply(rows);
      modal.close();
    };
  function rerender() {
    if (container) { if (modal.open) modal.close(); return; }
    matrix(proposed, m);
  }
  (container || modal).querySelectorAll("[data-time]").forEach(
    (b) =>
      (b.onclick = () => {
        const t = +b.dataset.time;
        if (proposed) {
          $("#gridError").textContent =
            "Apply the preview first to change locks.";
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
          esc(p.name) + " · " + s.start + "′",
          "<p>" +
            (old < 0
              ? "Bench"
              : "#" +
                s.roles[old] +
                " " +
                esc(roleFor(s.roles[old], state.game.shifts[t]))) +
            "</p>" +
            (!proposed && !s.locked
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
        $("#backGrid").onclick = rerender;
        if ($("#lockCell"))
          $("#lockCell").onclick = () => {
            state.game.shifts[t].locks = s.locks = locked
              ? s.locks.filter((x) => x !== i)
              : [...s.locks, i];
            change();
            rerender();
          };
        if ($("#swapGo"))
          $("#swapGo").onclick = () => {
            const v = $("#swap").value;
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
              $("#swapError").textContent = issues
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
