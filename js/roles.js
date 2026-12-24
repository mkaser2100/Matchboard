import { state, esc, popup, main } from "./shared.js";
import { systems, positions, role } from "./formations.js";
import { change } from "./supabase.js";
const formats = new WeakMap();
export function snapshot(g) {
  g.profiles ??= {};
  g.trials ??= {};
  for (const name of g.names) {
    const key = g.n + ":" + name,
      p = state.team.profiles?.[key];
    if (!Object.hasOwn(g.profiles, key) && p) {
      const { main, alt, alt2, gk, dev } = p;
      g.profiles[key] = { main, alt, alt2, gk };
      g.trials[key] = dev || 0;
    }
  }
  g.roleSnapshot = true;
}
export function renderRoster() {
  const t = state.team,
    n = formats.get(t) || state.game?.n || t.games[0]?.n || 9;
  const labels = ["Primary", "Secondary 1", "Secondary 2", "★ Development"],
    keys = ["main", "alt", "alt2", "dev"];
  const nums = [
    ...new Set(systems[n].flatMap((f) => positions(f).map((p) => p.number))),
  ].sort((a, b) => a - b);
  const label = (r) => "#" + r + " " + role(r, systems[n][0]);
  const chip = (text, color) =>
    '<span style="background:' +
    color +
    ';color:#112237;padding:4px 7px;border-radius:6px;font-size:12px">' +
    esc(text) +
    "</span>";
  main.innerHTML =
    '<section class="team-roster-page"><div class="team-section-heading"><h2>Roster · ' +
    t.roster.length +
    "</h2><div class=row>" +
    (state.game ? "<button data-action=resumeGame>Back to game</button>" : "") +
    "<button data-action=roster>Edit roster</button></div></div><div class=row><label>Defaults for<select id=roleFormat>" +
    [5, 7, 9, 11]
      .map(
        (v) =>
          '<option value="' +
          v +
          '" ' +
          (v === n ? "selected" : "") +
          ">" +
          v +
          "v" +
          v +
          "</option>",
      )
      .join("") +
    "</select></label>" +
    chip("Primary", "#62e1bd") +
    chip("Secondary", "#a6d9f6") +
    chip("★ Development", "#e1c6f9") +
    chip("GK", "#ffe29a") +
    "</div><div class=roster-list>" +
    t.roster
      .map((name, i) => {
        const p = t.profiles?.[n + ":" + name] || {};
        return (
          "<div class=roster-row><div><strong>" +
          esc(name) +
          "</strong><div class=row>" +
          keys
            .map((k, j) =>
              p[k]
                ? chip(
                    (j === 3 ? "★ " : "") + label(p[k]),
                    ["#62e1bd", "#a6d9f6", "#a6d9f6", "#e1c6f9"][j],
                  )
                : "",
            )
            .join("") +
          (p.gk ? chip("GK", "#ffe29a") : "") +
          (!p.main ? "<small>Primary not set</small>" : "") +
          '</div></div><button data-editrole="' +
          i +
          '">Edit</button></div>'
        );
      })
      .join("") +
    "</div></section>";
  main.querySelector("#roleFormat").onchange = (e) => {
    formats.set(t, +e.target.value);
    renderRoster();
  };
  main.querySelectorAll("[data-editrole]").forEach(
    (b) =>
      (b.onclick = () => {
        const name = t.roster[b.dataset.editrole],
          key = n + ":" + name,
          p = t.profiles?.[key] || {};
        popup(
          esc(name) + " · " + n + "v" + n,
          keys
            .map(
              (k, j) =>
                "<label>" +
                labels[j] +
                '<select name="' +
                k +
                '"><option value="0">Not set</option>' +
                [...new Set([...nums, p[k]])]
                  .filter((r) => r && (!j || r !== 1))
                  .map(
                    (r) =>
                      '<option value="' +
                      Number(r) +
                      '" ' +
                      (p[k] === r ? "selected" : "") +
                      ">" +
                      esc(label(r)) +
                      "</option>",
                  )
                  .join("") +
                "</select></label>",
            )
            .join("") +
            "<label><input type=checkbox name=gk " +
            (p.gk ? "checked" : "") +
            "> Eligible to play goalkeeper</label><p>Only new " +
            n +
            "v" +
            n +
            " games use these defaults.</p>",
          "Save positions",
          (d) => {
            const vals = keys.map((k) => +d[k]).filter(Boolean);
            if (
              new Set(vals).size !== vals.length ||
              (+d.dev &&
                [
                  [2, 3],
                  [4, 5],
                ].some(
                  (pair) => pair.includes(+d.dev) && pair.includes(+d.main),
                ))
            ) {
              alert(
                "Choose distinct roles. Development must differ from the primary position group.",
              );
              return false;
            }
            saveRoles(t, key, {
              ...Object.fromEntries(keys.map((k) => [k, +d[k]])),
              gk: !!d.gk || +d.main === 1,
            });
            change(false);
          },
        );
      }),
  );
}
export function saveRoles(t, key, p) {
  for (const g of t.games)
    if (!g.roleSnapshot && g.names.some((name) => g.n + ":" + name === key))
      snapshot(g);
  t.profiles ??= {};
  t.profiles[key] = p;
}
