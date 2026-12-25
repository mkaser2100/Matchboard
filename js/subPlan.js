import { screens, clock, state, modal, $, esc, roleFor } from "./shared.js";
import { model, panel, profileForm, automaticStart } from "./playerProfiles.js";
import {
  kind,
  hardIssues,
} from "./optimizer.js";
import { fmtMin, signedMin } from "./minuteReview.js";
import { review, renderReview } from "./planReview.js?v=1";
export { review };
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
    delete box.dataset.planning;
    box.setAttribute("role", "alert");
    const message = document.createElement("span");
    message.className = "planner-warning-message";
    message.textContent = msg;
    box.replaceChildren(message);
    // Offer manual editing only when it helps recover from a failed plan.
    const inspect = document.createElement("button");
    inspect.type = "button";
    inspect.textContent = "Review shifts and locks →";
    inspect.onclick = () => {
      modal.close();
      screens.grid();
    };
    box.append(inspect);
    $("#profiles")
      ?.querySelectorAll("input,select,button")
      .forEach((el) => (el.disabled = false));
  };
  worker = new Worker(
    new URL("./solveWorker.js?v=keeper-halftime2", import.meta.url),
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
  box.dataset.planning = "true";
  box.setAttribute("role", "status");
  box.textContent = m.settings.from
    ? "Planning remaining shifts…"
    : "Planning all shifts…";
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
export function matrix(proposed = null, m = model(), container = null) {
  const pending = activeDraft();
  if (pending) {
    proposed = pending.rows;
    m = pending.model;
  }
  const root = container || modal;
  const planbar = container ? (container.querySelector(".planbar") || (container.previousElementSibling?.matches(".planbar") ? container.previousElementSibling : null)) : null;
  const query = (selector) => root.querySelector(selector);
  const rows = proposed || m.shifts.map((s) => s.ids);
  const report = review(m, rows);
  const { errors, hard, minutes } = report;
  const { comparison, inactive } = minutes;
  const missed = comparison.filter((p) => Math.abs(p.delta) > 0.001);
  const conflicts = new Map();
  for (const issue of hard)
    for (const [i, t] of issue.cells) {
      const key = i + "," + t;
      conflicts.set(key, [...(conflicts.get(key) || []), issue.message]);
    }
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
      <button type="button" id="showGaps">Plan review ↓</button>
      <span>${hard.length ? hard.length + " rule conflicts" : "Mandatory rules met"} · ${missed.length} target gaps</span></div>` +
      "<div class=scroll><table><thead><tr><th>Player</th>" +
      S.map(
        (s, t) =>
          '<th tabindex="-1" data-review-time="' +
          t +
          '"><button data-time="' +
          t +
          '"' +
          (t < m.settings.from
            ? ' disabled title="Past or active shift"'
            : "") +
          ">" +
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
              const cell =
                'data-review-cell="' + i + "," + t + '" tabindex="-1"';
              if (p.absent?.[t])
                return (
                  "<td " +
                  cell +
                  (conflicts.has(i + "," + t)
                    ? ' class="pr-unavailable-conflict"'
                    : "") +
                  "><small>Unavailable</small></td>"
                );
              const r = getRole(s, rows[t], i),
                k = kind(p, r),
                reason = conflicts.get(i + "," + t);
              return (
                "<td " +
                cell +
                '><button data-cell="' +
                i +
                "," +
                t +
                '"' +
                (t < m.settings.from ? " disabled" : "") +
                ' title="' +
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
      renderReview(m, report, esc, clock),
  );
  if (container) {
    const actions = container.firstElementChild;
    actions.classList.add("draftActions");
    if (planbar) {
      planbar.classList.add("compact-plan-actions");
      if (!proposed && !state.game.unplanned && !planbar.querySelector('[data-action="fieldShift"], [data-action="lineup"]')) {
        const field = document.createElement("button");
        field.type = "button";
        field.dataset.action = "lineup";
        field.textContent = "View shifts on field";
        planbar.append(field);
      }
      query(".health").append(planbar);
    }
    const detail = query("#planReview");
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
        query("#review-minutes").open = true;
        const entry = query('[data-review-player="' + i + '"]');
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
  query("#showGaps").onclick = () =>
    query("#planReview").scrollIntoView({ block: "start" });
  root.querySelectorAll("[data-review-jump]").forEach((button) => {
    button.onclick = () => {
      const [i, t] = button.dataset.reviewJump.split(",");
      const cell =
        i === "shift"
          ? query('[data-review-time="' + t + '"]')
          : query('[data-review-cell="' + i + "," + t + '"]');
      if (!cell) return;
      root
        .querySelectorAll(".pr-jump-highlight")
        .forEach((el) => el.classList.remove("pr-jump-highlight"));
      cell.classList.add("pr-jump-highlight");
      cell.scrollIntoView({ block: "center", inline: "center" });
      cell.focus({ preventScroll: true });
    };
  });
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
