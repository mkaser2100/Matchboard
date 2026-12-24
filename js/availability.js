import { state, esc, clock, popup, modal } from "./shared.js";
import { change } from "./supabase.js";
import { reconcileGameRoster } from "./teams.js?v=bench2";
import { snapshot } from "./roles.js";
export const present = (g, i, s) => {
  const w = g.windows?.["@" + g.names[i]];
  return !w || (s.start >= w[0] && s.end <= w[1]);
};
export function clean(g, s) {
  for (const p of s.slots) {
    if (p.id >= 0 && !present(g, p.id, s)) {
      p.id = -1;
      s.locked = false;
      g.unplanned = true;
    }
    p.subs = p.subs.filter((i) => present(g, i, s));
  }
  if (s.locks) s.locks = s.locks.filter((i) => present(g, i, s));
}
export function controls(names, g) {
  return (
    '<div id="attendance">' +
    names
      .map((name, i) => {
        const w = g?.windows?.["@" + name],
          status =
            g && !g.names.includes(name)
              ? "Out"
              : w?.[0]
                ? "Arrives late"
                : w
                  ? "Leaves early"
                  : "Available";
        return (
          '<div class="att"><strong>' +
          esc(name) +
          '</strong><select aria-label="' +
          esc(name) +
          ' availability" name="p' +
          i +
          '">' +
          ["Available", "Arrives late", "Leaves early", "Out"]
            .map(
              (v) =>
                "<option " +
                (v === status ? "selected" : "") +
                ">" +
                v +
                "</option>",
            )
            .join("") +
          '</select><select aria-label="' +
          esc(name) +
          ' shift boundary" name="cut' +
          i +
          '" hidden></select></div>'
        );
      })
      .join("") +
    "</div>"
  );
}
export function refresh(form, shifts, g) {
  const counts = {};
  form.querySelectorAll(".att").forEach((row, i) => {
    const [status, cut] = row.querySelectorAll("select"),
      v = status.value;
    counts[v] = (counts[v] || 0) + 1;
    const late = v === "Arrives late";
    cut.hidden = !late && v !== "Leaves early";
    status.style.color =
      v === "Available" ? "" : v === "Out" ? "#e57373" : "#d3a139";
    if (cut.hidden) {
      cut.replaceChildren();
      return;
    }
    const w = g?.windows?.["@" + row.querySelector("strong").textContent];
    const index =
      Number(cut.value) ||
      shifts.findIndex((s) => s.start === w?.[late ? 0 : 1]);
    cut.innerHTML = shifts
      .slice(1)
      .map(
        (s, j) =>
          '<option value="' +
          (j + 1) +
          '">' +
          (late ? "From " : "Until ") +
          clock(s.start) +
          "</option>",
      )
      .join("");
    cut.value = String(
      index > 0 && index < shifts.length ? index : late ? 1 : shifts.length - 1,
    );
  });
  const summary = form.querySelector("details summary");
  if (summary)
    summary.textContent =
      Object.entries(counts)
        .map(
          ([k, v]) =>
            v +
            " " +
            (k === "Available"
              ? "full game"
              : k === "Arrives late"
                ? "late"
                : k === "Leaves early"
                  ? "early"
                  : "out"),
        )
        .join(" · ") + " · Edit availability";
}
export function configure(g, names, d) {
  const windows = {},
    active = [];
  for (const [i, name] of names.entries()) {
    const status = d["p" + i];
    if (status === "Out") continue;
    active.push(name);
    if (status === "Available") continue;
    const cut = g.shifts[+d["cut" + i]]?.start;
    if (!cut) {
      alert("Choose at least two shifts for partial availability.");
      return false;
    }
    windows["@" + name] = status === "Arrives late" ? [cut, g.total] : [0, cut];
  }
  const test = { windows, names: active };
  for (const s of g.shifts)
    if (active.filter((_, i) => present(test, i, s)).length < g.n) {
      alert(
        "Too few players at " +
          clock(s.start) +
          ". You need " +
          g.n +
          " available.",
      );
      return false;
    }
  if (
    g.shifts.some((s) =>
      s.slots.some(
        (p) =>
          (p.id >= 0 && !present({ ...g, windows }, p.id, s)) ||
          (p.id >= 0 && !active.includes(g.names[p.id])),
      ),
    ) &&
    !confirm(
      "Clear unavailable assignments and affected locks? Review open positions before kickoff.",
    )
  )
    return false;
  reconcileGameRoster(g, active, active, true);
  g.windows = windows;
  g.out = names.filter((n) => !active.includes(n));
  for (const s of g.shifts) clean(g, s);
  snapshot(g);
  return true;
}
export function editAvailability() {
  const g = state.game;
  if (g.live || g.playingTime?.actual)
    return alert("This game has live or recorded minutes.");
  const names = [
    ...new Set([...g.names, ...state.team.roster, ...(g.out || [])]),
  ];
  popup(
    "Player availability",
    controls(names, g),
    "Apply availability",
    (d) => {
      if (!configure(g, names, d)) return false;
      g.updatedAt = new Date().toISOString();
      change(false);
    },
  );
  const f = modal.querySelector("form");
  f.onchange = () => refresh(f, g.shifts, g);
  f.onchange();
}
export function notes(g) {
  return (
    g.names
      .map((name) => {
        const w = g.windows?.["@" + name];
        return w
          ? '<div class="row">' +
              esc(name) +
              " · " +
              (w[0] ? "From " + clock(w[0]) : "Until " + clock(w[1])) +
              "</div>"
          : "";
      })
      .join("") +
    (g.out?.length
      ? "<small>Out · " + g.out.map(esc).join(", ") + "</small>"
      : "")
  );
}
