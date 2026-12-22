import { state, modal, $, esc, roleFor } from "./shared.js";
import { model, panel, profileForm } from "./playerProfiles.js";
import { kind, requiredKeeper } from "./optimizer.js";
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
    box.textContent = msg;
    $("#profiles")
      ?.querySelectorAll("input,select,button")
      .forEach((el) => (el.disabled = false));
  };
  worker = new Worker(new URL("./solveWorker.js", import.meta.url), {
    type: "module",
  });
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
  const errors = [],
    notes = [],
    totals = [];
  const { players: P, settings: c, shifts: S } = m;
  for (const [t, s] of S.entries()) {
    const row = rows[t],
      prev = rows[t - 1];
    const required = requiredKeeper(c, s, m.total);
    if (required >= 0 && row[s.roles.indexOf(1)] !== required)
      errors.push("Keeper selection conflict in shift " + (t + 1) + ".");
    if (new Set(row).size !== m.n || row.some((i) => !P[i]))
      errors.push("Invalid shift " + (t + 1));
    if (
      row.some(
        (id, j) =>
          id !== s.ids[j] &&
          (s.locked ||
            t < c.from ||
            (!t && c.start) ||
            s.locks.includes(id) ||
            s.locks.includes(s.ids[j])),
      )
    )
      errors.push("Shift " + (t + 1) + " has a fixed assignment.");
    if (t) {
      if (row.filter((i) => !prev.includes(i)).length > c.subs)
        notes.push("Shift " + (t + 1) + " exceeds the substitution goal.");
      if (
        c.keeper !== "Flexible" &&
        (c.keeper === "Full game" || s.start !== m.total / 2) &&
        row[s.roles.indexOf(1)] !== prev[S[t - 1].roles.indexOf(1)]
      )
        errors.push("Keeper changes in shift " + (t + 1) + ".");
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
      secondary = 0,
      trial = 0,
      on = 0,
      off = 0,
      maxOn = 0,
      maxOff = 0;
    S.forEach((s, t) => {
      const r = getRole(s, rows[t], i),
        k = kind(p, r),
        d = s.end - s.start;
      if (k === "invalid")
        errors.push(
          p.name + " isn’t approved for #" + r + " in shift " + (t + 1) + ".",
        );
      if (r) min += d;
      if (r && r !== 1) field += d;
      if (k === "primary") primary += d;
      if (k === "trial") trial++;
      if (["trial", "secondary"].includes(k)) secondary++;
      maxOn = Math.max(maxOn, (on = r ? on + 1 : 0));
      maxOff = Math.max(maxOff, (off = r ? 0 : off + 1));
    });
    totals.push(min);
    if (p.dev && trial !== 1)
      errors.push(p.name + " needs exactly one shift at #" + p.dev + ".");
    if (secondary > c.cap)
      errors.push(p.name + " exceeds the secondary limit.");
    const issues = [];
    if (c.mode === "Custom" && p.target !== min)
      issues.push(min + " of " + p.target + " min");
    if (p.main !== 1 && field && primary * 100 < field * c.primary)
      issues.push(Math.round((primary * 100) / field) + "% primary");
    if (maxOff > c.rest) issues.push(maxOff + " consecutive rests");
    if (maxOn > c.run) issues.push(maxOn + " consecutive shifts on");
    if (!min) issues.push("no playing time");
    if (issues.length) notes.push(p.name + " · " + issues.join(", "));
  }
  return { errors, notes, totals };
}
export function matrix(proposed = null, m = model()) {
  const rows = proposed || m.shifts.map((s) => s.ids);
  const { errors, notes, totals } = review(m, rows);
  const S = m.shifts;
  const label = (s, i) => s.locked || s.locks.includes(i);
  panel(
    proposed ? "Review proposed plan" : "Sub plan",
    "<div class=row><button id=preferences>Profiles & rules</button>" +
      (proposed
        ? "<button id=applyPlan class=primary " +
          (errors.length ? "disabled" : "") +
          ">Apply plan</button>"
        : "") +
      "</div>" +
      "<p>Tap a cell to edit or lock it. Tap a shift time to lock the whole shift. Times show minutes from kickoff.</p>" +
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
                k = kind(p, r);
              return (
                '<td><button data-cell="' +
                i +
                "," +
                t +
                '" title="' +
                esc(p.name) +
                " · " +
                (r ? esc(roleFor(r, state.game.shifts[t])) : "Bench") +
                '" class="' +
                k +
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
      errors.map(esc).join("<br>") +
      "</div>" +
      (notes.length
        ? "<p>Review these preferences</p>" + notes.map(esc).join("<br>")
        : "") +
      (proposed
        ? "<p>Apply replaces the displayed shifts. Close to discard this preview. Profile settings are retained.</p>"
        : ""),
  );
  $("#preferences").onclick = setup;
  if (proposed)
    $("#applyPlan").onclick = () => {
      apply(rows);
      modal.close();
    };
  function rerender() {
    matrix(proposed, m);
  }
  modal.querySelectorAll("[data-time]").forEach(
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
  modal.querySelectorAll("[data-cell]").forEach(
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
            const issues = review(m, candidate).errors.filter(
              (x) => !errors.includes(x),
            );
            if (issues.length) {
              $("#swapError").textContent = issues.join(" ");
              return;
            }
            row.splice(0, row.length, ...a);
            if (!proposed) apply(rows);
            rerender();
          };
      }),
  );
}
