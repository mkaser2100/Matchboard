import { present } from "./availability.js";
import { saveRoles } from "./roles.js";
import {
  clock,
  state,
  positionNumber,
  roleFor,
  esc,
  modal,
  $,
} from "./shared.js";
import { change } from "./supabase.js";
import {
  kind,
  rotationPreferences,
  restLimit,
  halfShifts,
  sameTime,
  isInsidePeriod,
  suggestedMinutes,
} from "./optimizer.js";
export const defaults = {
  mode: "Balanced",
  keeper: "Halves",
  cap: 2,
  primary: 70,
  ...rotationPreferences(),
  run: 3,
  start: true,
  continuity: true,
  backups: true,
};
// Rotation style is independent of the playing-time strategy.
export const rotationStyles = {
  Competitive: { cap: 1, primary: 90, run: 4, continuity: true, backups: true },
  Balanced: { cap: 2, primary: 70, run: 3, continuity: true, backups: true },
  Development: { cap: 4, primary: 50, run: 2, continuity: false, backups: true },
};
export function styleValues(name, shifts) {
  const p = rotationStyles[name];
  return { ...p, cap: Math.min(p.cap, shifts), run: Math.min(p.run, shifts) };
}
export function rotationStyle(settings, shifts) {
  return Object.keys(rotationStyles).find(name => {
    const p = styleValues(name, shifts);
    return Object.keys(p).every(k => p[k] === settings[k]);
  }) || "Custom";
}
// Before kickoff plan the full game. In a live match never regenerate a
// confirmed or already-started shift, even if a substitution was missed.
export function automaticStart(g, now = Date.now()) {
  const l = g.live;
  if (l?.done || Array.isArray(g.playingTime?.actual)) return g.shifts.length;
  if (!l) return 0;
  const limit = g.halves !== 1 && !l.second ? g.total / 2 : g.total;
  const elapsed = Math.min(limit, l.base + (l.since ? Math.max(0, now - l.since) / 60000 : 0));
  const next = g.shifts.findIndex((s, i) => i > l.index && s.start >= elapsed);
  return next < 0 ? g.shifts.length : next;
}

// Actual minutes already logged, plus the current lineup until the first
// future shift. Using its fixed boundary keeps draft signatures stable.
function liveCredit(g, from) {
  if (!g.live || g.live.done || !g.live.log?.length || from === 0) return undefined;
  const cutoff = g.shifts[from]?.start ?? g.total;
  const result = g.names.map(() => 0);
  const log = g.live.log;
  log.forEach(({time, ids}, i) => {
    const d = Math.max(0, Math.min(cutoff, log[i + 1]?.time ?? cutoff) - time);
    for (const id of new Set(ids)) if (id >= 0 && id < result.length) result[id] += d;
  });
  return result;
}
export function model(from) {
  const g = state.game;
  from = Math.max(automaticStart(g), from ?? 0);
  const shifts = g.shifts.map((s) => ({
    start: s.start,
    end: s.end,
    locked: !!s.locked,
    locks: s.locks || [],
    roles: s.slots.map((_, j) => positionNumber(j, s)),
    ids: s.slots.map((q) => q.id),
    backups: s.slots.map((q) => q.subs),
  }));
  const players = g.names.map((name, i) => {
    const key = g.n + ":" + name;
    const saved =
      g.profiles?.[key] ??
      (g.roleSnapshot ? undefined : state.team.profiles?.[key]);
    const j = shifts[0].ids.indexOf(i);
    const suggested =
      shifts[0].roles[j] ||
      shifts[0].roles.find((r, x) => shifts[0].backups[x].includes(i)) ||
      0;
    return {
      name,
      key,
      main: suggested,
      alt: 0,
      alt2: 0,
      gk: suggested === 1,
      target: 0,
      ...saved,
      timePreference: saved?.timePreference ?? state.team.timePreferences?.[name] ?? "standard",
      absent: g.shifts.map((s) => !present(g, i, s)),
      dev: g.trials?.[key] || 0,
    };
  });
  return {
    players,
    shifts,
    liveCredit: liveCredit(g, from),
    settings: {
      ...defaults,
      ...styleValues("Balanced", shifts.length),
      ...g.settings,
      ...rotationPreferences(g.settings),
      halves: g.halves === 1 ? 1 : 2,
      from,
    },
    total: g.total,
    n: g.n,
  };
}
export function panel(title, html) {
  modal.classList.add("planner");
  modal.innerHTML =
    '<div class="row"><h2 style="margin-right:auto">' +
    title +
    '</h2><button data-action="close" aria-label="Close">×</button></div>' +
    html;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
export function profileForm(build) {
  const { players: P, shifts: S, settings: C, n, total } = model();
  const roles = [
    ...new Set([
      ...S.flatMap((s) => s.roles),
      ...P.flatMap((p) => [
        p.main,
        p.alt,
        p.alt2,
        state.game.trials?.[p.key],
      ]).filter(Boolean),
    ]),
  ].sort((a, b) => a - b);
  const keeperSelect = (key, label, placeholder = "Auto · eligible only") =>
    '<label id="' +
    key +
    'Label">' +
    label +
    '<select aria-label="' +
    key +
    '"><option value="-1">' +
    placeholder +
    "</option>" +
    P.map(
      (p, i) =>
        '<option value="' +
        i +
        '" ' +
        (C[key] === i ? "selected" : "") +
        ">" +
        esc(p.name) +
        "</option>",
    ).join("") +
    "</select></label>";
  const count = C.halves;
  const halves = count === 1 ? ["firstGK"] : ["firstGK", "secondGK"];
  const halfControls = (key, h) => {
    const start = (h * total) / count,
      mid = start + total / (2 * count);
    const cuts = S.filter(
      (s) => isInsidePeriod(s.start, start, start + total / count),
    );
    const nearest = cuts.reduce(
      (a, b) =>
        !a || Math.abs(b.start - mid) < Math.abs(a.start - mid) ? b : a,
      null,
    );
    const selected = cuts.find((s) => sameTime(s.start, C[key + "At"])) || nearest;
    return (
      '<div class="prefs" id="' +
      key +
      'Group">' +
      keeperSelect(key, h ? "Second half keeper" : "Opening keeper") +
      (cuts.length
        ? keeperSelect(
            key + "Relief",
            "Second goalie (optional)",
            "None · play full half",
          ) +
          '<label id="' +
          key +
          'AtLabel">Switch at<select aria-label="' +
          key +
          'At">' +
          cuts
            .map(
              (s) =>
                '<option value="' +
                s.start +
                '" ' +
                (s === selected ? "selected" : "") +
                ">Shift " +
                (S.indexOf(s) + 1) +
                " · " +
                clock(s.start) +
                "</option>",
            )
            .join("") +
          "</select></label>"
        : '<small id="' +
          key +
          'Solo">Add a shift within this half to split goalkeeper time.</small>') +
      "</div>"
    );
  };
  const choice = (field, v, list) =>
    '<select aria-label="' +
    field +
    '">' +
    list
      .map(
        (r) =>
          '<option value="' +
          r +
          '" ' +
          (r === v ? "selected" : "") +
          ">" +
          (!r
            ? "—"
            : typeof r === "number"
              ? "#" + r + " " + esc(roleFor(r))
              : r) +
          "</option>",
      )
      .join("") +
    "</select>";
  const number = (field, v, max, step = 1, min = 0) =>
    '<input aria-label="' +
    field +
    '" type=number required min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" value="' +
    v +
    '">';
  const check = (id, label, on) =>
    '<label class="inline"><input id="' +
    id +
    '" type=checkbox ' +
    (on ? "checked" : "") +
    "> " +
    label +
    "</label>";
  panel(
    "Build rotation plan",
    '<form id="profiles"><p>Review suggested roles before building. #4/5 and #2/3 are interchangeable. A development pick aims for one shift there, counts toward the secondary limit and can be saved to the roster. Mandatory rotation rules take priority.</p>' +
      '<div class="minute-settings"><label>Minutes strategy' +
      choice("mode", C.mode, ["Balanced", "Equal", "Custom"]) +
      '</label><div><strong id="modeTitle"></strong><p id="modeHelp" aria-live="polite"></p></div></div>' +
      '<div class="minute-budget" id="budget" role="status"></div>' +
      '<div class="scroll"><table><thead><tr><th>Player</th><th>Primary</th><th>Secondary 1</th><th>Secondary 2</th><th>★ Development</th><th>GK eligible</th><th>Target min</th></tr></thead><tbody>' +
      P.map(
        (p) =>
          "<tr><th>" +
          esc(p.name) +
          (p.absent.some(Boolean)
            ? "<small>" +
              clock(
                S.reduce(
                  (a, s, t) => a + (p.absent[t] ? 0 : s.end - s.start),
                  0,
                ),
              ) +
              " available</small>"
            : "") +
          "</th>" +
          ["main", "alt", "alt2", "dev"]
            .map(
              (k) =>
                "<td>" +
                choice(
                  k,
                  k === "dev" ? state.game.trials?.[p.key] || 0 : p[k],
                  [0, ...roles.filter((r) => r !== 1 || k === "main")],
                ) +
                "</td>",
            )
            .join("") +
          '<td><input aria-label="Keeper" type=checkbox ' +
          (p.gk ? "checked" : "") +
          "></td><td>" +
          number("Target", Math.min(p.target, total), total, "any") +
          "</td></tr>",
      ).join("") +
      '</tbody></table></div><div class="prefs"><label>Keeper rotation' +
      choice("keeper", C.keeper, ["Halves", "Full game", "Flexible"]) +
      "</label></div>" +
      halves.map(halfControls).join("") +
      '<small id="keeperHelp">Goalkeeper minutes count toward playing time. To split a half, choose two different eligible keepers and a switch time. Leave the second goalie blank for a full half.</small>' +
      '<div class="playing-rules"><h3>Playing time rules</h3>' +
      check(
        "allowConsecutiveRests",
        "Avoid back-to-back bench shifts",
        !C.allowConsecutiveRests,
      ) +
      check(
        "requireBothHalves",
        count === 1
          ? "Require playing time for every player"
          : "Everyone plays in both halves",
        C.requireBothHalves,
      ) +
      '<div class="prefs"><label id="restLabel">Maximum consecutive rests' +
      number("rest", C.rest, Math.max(2, S.length, C.rest), 1, 2) +
      "</label></div>" +
      '<p id="rotationWarning" role="status"></p></div>' +
      '<section class="rotation-style"><h3>Rotation style</h3><p>Choose how players rotate between positions. Playing time is controlled separately.</p><div class="rotation-choices" role="group" aria-label="Rotation style">' +
      [["Competitive", "Prioritize player strengths and positional consistency."], ["Balanced", "Balance positional strengths with player development."], ["Development", "Give players more opportunities in different positions."]].map(([name, desc]) =>
        '<button type="button" data-rotation-style="' + name + '" aria-pressed="false"><strong>' + name + '</strong><small>' + desc + '</small></button>'
      ).join("") + '</div></section>' +
      check("start", "Keep my starting lineup", C.start) +
      check(
        "favorPrimary",
        "Prioritize primary positions",
        C.favorPrimary !== false,
      ) +
      check(
        "development",
        "Include development opportunities",
        C.development !== false,
      ) +
      '<div id=problem role=alert></div><div class="planner-actions"><button value=build class=primary>Generate plan →</button><button type=submit value=save hidden style="display:none">Keep settings and close</button></div></form>',
  );
  const form = $("#profiles");
  const game = state.game;
  if (game.live && !game.live.done)
    form.insertAdjacentHTML(
      "afterbegin",
      "<p>Replanning only changes future shifts. Recorded minutes and the current lineup are preserved.</p>",
    );
  function canGenerate() {
    if (automaticStart(game) >= S.length)
      throw Error("No future shifts remain to replan.");
  }
  const fold = (node, title, open = false) => {
    const d = document.createElement("details");
    d.innerHTML = "<summary>" + title + "</summary>";
    node.before(d);
    d.append(node);
    d.open = open;
    return d;
  };
  const rolesPanel = fold(
    form.querySelector(".scroll"),
    "Player positions and minute targets",
    P.some((p) => !p.main),
  );

  rolesPanel
    .querySelector(".scroll")
    .before(
      [...form.children].find(
        (e) => e.matches("p") && e.textContent.startsWith("Review suggested"),
      ),
    );

  const actions = form.querySelector(".planner-actions");


  form.prepend(
    Object.assign(document.createElement("strong"), {
      textContent:
        P.length + " available · " + n + " positions · " + S.length + " shifts",
    }),
  );
  form.addEventListener(
    "invalid",
    (e) => {
      if (rolesPanel.contains(e.target)) rolesPanel.open = true;
    },
    true,
  );
  const section = (title, help) => {
    const node = document.createElement("section");
    node.className = "plan-section";
    node.innerHTML = `<h3>${title}</h3><p>${help}</p>`;
    form.querySelector(".rotation-style").before(node);
    return node;
  };
  const cards = (field, options, onPick) => {
    const select = form.querySelector(`[aria-label="${field}"]`);
    select.closest("label").hidden = true;
    const group = document.createElement("div");
    group.className = "rotation-choices";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", field === "mode" ? "Playing time" : "Goalkeeper rotation");
    for (const [value, title, desc] of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.pick = value;
      button.innerHTML = `<strong>${title}</strong><small>${desc}</small>`;
      button.onclick = () => { onPick(value); form.dataset.edited = "1"; budget(); };
      group.append(button);
    }
    return group;
  };
  const playing = section("1. Playing time", "How do you want to distribute minutes?");
  const modeCards = cards("mode", [["Equal","Equal","Give every player as much equal playing time as possible."],["Balanced","Balanced","Distribute minutes based on roster playing time preferences."],["Custom","Custom","Set individual playing time targets for this game."]], v => { form.querySelector('[aria-label="mode"]').value = v; if(v === "Custom") initializeTargets(); });
  playing.append(form.querySelector(".minute-settings"), modeCards, $("#budget"), rolesPanel);
  $("#modeTitle").parentElement.hidden = true;
  rolesPanel.querySelector("summary").textContent = "Review player positions";
  const keeperSection = section("2. Goalkeepers", "How often do you want to change goalkeepers?");
  let keeperMode = C.keeper === "Halves" && halves.some(k => C[k + "Relief"] >= 0) ? "Split" : C.keeper;
  const keeperCards = cards("keeper", [["Full game","Full game","One keeper"],["Halves",count === 1 ? "Full period" : "Each half","One keeper per period"],["Split","Split halves","Change within a period"],["Flexible","Flexible","Rotate automatically"]], v => {
    keeperMode = v;
    form.querySelector('[aria-label="keeper"]').value = v === "Split" ? "Halves" : v;
    if (v !== "Split") for (const k of halves) { const r = form.querySelector(`[aria-label="${k}Relief"]`); if (r) r.value = "-1"; }
  });
  keeperSection.append(form.querySelector('.prefs:has([aria-label="keeper"])'), keeperCards);
  for (const key of halves) keeperSection.append($("#" + key + "Group"));
  keeperSection.append($("#keeperHelp"));
  const rules = section("3. Substitution preferences", "Choose how players take turns on and off the field.");
  const ruleBox = form.querySelector(".playing-rules");
  ruleBox.querySelector("h3").remove();
  ruleBox.prepend($("#requireBothHalves").closest("label"));
  ruleBox.insertBefore($("#start").closest("label"), $("#restLabel").parentElement);
  rules.append(ruleBox);
  $("#favorPrimary").closest("label").remove();
  $("#development").closest("label").remove();
  form.querySelector(".rotation-style h3").textContent = "4. Rotation style";
  form.querySelector(".minute-settings").hidden = true;
  const stats = form.querySelector(":scope > strong");
  stats.className = "plan-stats";
  stats.innerHTML = [[P.length,"Available players"],[n,"On the field"],[S.length,"Total shifts"]].map(([v,l])=>`<span><b>${v}</b><small>${l}</small></span>`).join("");
  form.onkeydown = (e) => {
    if (e.key === "Enter" && e.target.type === "number") e.preventDefault();
  };

  const val = (k) => form.querySelector('[aria-label="' + k + '"]').value;
  // Legacy custom configurations fall back to Balanced when settings are saved.
  let selectedStyle = rotationStyle(C, S.length);
  if (selectedStyle === "Custom") selectedStyle = "Balanced";
  const readStyle = () => styleValues(selectedStyle, S.length);
  const updateStyle = () => {
    form.querySelectorAll("[data-rotation-style]").forEach(b =>
      b.setAttribute("aria-pressed", String(b.dataset.rotationStyle === selectedStyle)));
  };
  form.querySelectorAll("[data-rotation-style]").forEach(b => b.onclick = () => {
    selectedStyle = b.dataset.rotationStyle;
    form.dataset.edited = "1";
    updateStyle();
  });
  updateStyle();
  const rows = [...form.querySelectorAll("tbody tr")];
  const allocation = document.createElement("section");
  allocation.className = "minute-allocation";
  allocation.innerHTML = '<div class="row"><h3 style="margin-right:auto">Individual playing time</h3><button type="button" id="resetEqual">Reset to equal</button></div><p>Adjust by one shift or enter minutes directly.</p><div class="allocation-list"></div>';
  rolesPanel.before(allocation);
  const targetInputs = rows.map(row=>row.querySelector('[aria-label="Target"]'));
  const durations = [...new Set(S.map(s=>s.end-s.start))];
  const step = durations.length===1 ? durations[0] : 1;
  if(durations.length!==1) allocation.querySelector("p").textContent="Shift lengths vary. Adjust by one minute or enter minutes directly.";
  const maxes = P.map(p=>S.reduce((a,s,t)=>a+(p.absent[t]?0:s.end-s.start),0));
  const fmt = v=>Number(v.toFixed(6));
  const controls = [];
  const setTarget = (i,v)=>{targetInputs[i].value=fmt(Math.max(0,Math.min(maxes[i],v)));};
  const reset = weighted=>suggestedMinutes({players:P,shifts:S,n},weighted).forEach((v,i)=>setTarget(i,v));
  let initialized = targetInputs.some(x=>+x.value>0);
  targetInputs.forEach((x,i)=>{x.max=maxes[i];setTarget(i,+x.value);});
  function initializeTargets(){if(!initialized){reset(true);initialized=true;}}
  for(const i of P.map((_,i)=>i).sort((a,b)=>P[a].name.localeCompare(P[b].name))){
    const line=document.createElement("div");line.className="allocation-row";
    line.innerHTML=`<div><strong>${esc(P[i].name)}</strong><small>${maxes[i]} min available</small></div><button type="button" aria-label="Decrease ${esc(P[i].name)} minutes">−</button><input type="number" min="0" max="${maxes[i]}" step="any" aria-label="${esc(P[i].name)} target minutes"><button type="button" aria-label="Increase ${esc(P[i].name)} minutes">+</button>`;
    const [minus,plus]=line.querySelectorAll("button"),input=line.querySelector("input");
    const adjust=delta=>{setTarget(i,+targetInputs[i].value+delta);form.dataset.edited="1";budget();};
    minus.onclick=()=>adjust(-step);plus.onclick=()=>adjust(step);
    input.oninput=()=>{setTarget(i,Number(input.value)||0);form.dataset.edited="1";budget();};
    controls.push({i,input,minus,plus});allocation.querySelector(".allocation-list").append(line);
  }
  allocation.querySelector("#resetEqual").onclick=()=>{reset(false);initialized=true;form.dataset.edited="1";budget();};
  if(val("mode")==="Custom") initializeTargets();
  const budget = () => {
    for (const key of halves) {
      const halvesMode = val("keeper") === "Halves";
      const split = keeperMode === "Split";
      $("#" + key + "Group").style.display =
        halvesMode || (key === "firstGK" && val("keeper") === "Full game")
          ? "grid"
          : "none";
      const relief = $("#" + key + "ReliefLabel");
      if (!relief) {
        $("#" + key + "Solo").style.display = halvesMode ? "block" : "none";
        continue;
      }
      relief.style.display = halvesMode && split ? "grid" : "none";
      $("#" + key + "AtLabel").style.display =
        halvesMode && split && +val(key + "Relief") >= 0 ? "grid" : "none";
    }
    for (const b of modeCards.children) b.setAttribute("aria-pressed", String(b.dataset.pick === val("mode")));
    for (const b of keeperCards.children) b.setAttribute("aria-pressed", String(b.dataset.pick === keeperMode));
    $("#keeperHelp").textContent =
      "Goalkeeper minutes count toward total playing time." +
      (keeperMode === "Halves" && count === 2
        ? " Halftime swaps do not require a bench shift."
        : keeperMode === "Split" || keeperMode === "Flexible"
          ? " Within a half, rest one shift before entering goal and one after leaving goal."
          : "");
    const custom = val("mode") === "Custom";
    rolesPanel.querySelector("summary").textContent = "Review player positions (optional)";
    allocation.hidden = !custom;
    rolesPanel.classList.remove("show-targets");
    for(const {i,input,minus,plus} of controls){const v=+targetInputs[i].value;if(document.activeElement!==input)input.value=v;minus.disabled=v<=0;plus.disabled=v>=maxes[i];}

    const r = {
      allowConsecutiveRests: !$("#allowConsecutiveRests").checked,
      requireBothHalves: $("#requireBothHalves").checked,
      autoSubs: true,
      rest: Number(val("rest")),
    };
    const limit = restLimit(r);
    $("#restLabel").style.display = r.allowConsecutiveRests ? "grid" : "none";
    const warnings = [];
    if (
      !P.some((p) => p.absent.some(Boolean)) &&
      S.length > limit &&
      P.length > n * (limit + 1)
    )
      warnings.push(
        "Too many available players for this rest limit. Select fewer players or allow longer rests.",
      );
    if (
      r.requireBothHalves &&
      halfShifts(S, total, count).some(
        (h) =>
          h.length * n < P.filter((p) => h.some((t) => !p.absent[t])).length,
      )
    )
      warnings.push(
        "Too few lineup spots in a half for every player. Shorten shifts or change the both-halves requirement.",
      );
    $("#rotationWarning").textContent = warnings.join(" ");
    const sum = rows.reduce(
      (a, row) => a + Number(row.querySelector("[type=number]").value),
      0,
    );
    const mode = val("mode"),
      available = n * total,
      diff = fmt(available - sum);
    $("#modeTitle").textContent =
      mode === "Custom"
        ? "Individual targets active"
        : mode === "Equal"
          ? "Equal playing time"
          : "Use roster playing time preferences";
    $("#modeHelp").textContent =
      mode === "Custom"
        ? "The planner prioritizes your targets over tactical preferences. Mandatory rotation and approved positions still come first."
        : (sum > 0
            ? "Your entered targets are saved but not used in this mode. "
            : "") +
          "Edit any target to switch to Custom automatically, or choose Custom above.";
    $("#budget").classList.toggle(
      "budget-warning",
      mode === "Custom" && Math.abs(diff) > 0.001,
    );
    $("#budget").textContent =
      mode === "Custom"
        ? "Target budget: " +
          fmt(sum) +
          " / " +
          available +
          " min · " +
          (Math.abs(diff) < 0.001
            ? "Balanced budget"
            : diff > 0
              ? "Add " + diff + " min to your targets before previewing."
              : "Reduce your targets by " + -diff + " min before previewing.")
        : "Available: " +
          available +
          " player-minutes · " +
          (available / P.length).toFixed(1) +
          " min per player on average." +
          (sum > 0 ? " Entered targets: " + sum + " min (inactive)." : "");
    $("#budget").style.setProperty("--allocated", Math.min(100,Math.max(0,sum/available*100))+"%");
    $("#budget").classList.toggle("allocation-budget",custom);
    form.querySelector('[value="build"]').disabled =
      mode === "Custom" && Math.abs(diff) > 0.001;
  };
  budget();
  form.oninput = (event) => {
    if (event.target.matches('[aria-label="Target"]')) {
      form.querySelector('[aria-label="mode"]').value = "Custom";
    }
    budget();
  };
  form.onchange = budget;
  form.addEventListener("input", () => (form.dataset.edited = "1"));
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  cancel.onclick = () => modal.close();
  actions.prepend(cancel);
  // The close (×) action uses the hidden save submitter to retain valid settings.
  modal
    .querySelector("[data-action=close]")
    .setAttribute("aria-label", "Keep settings and close");

  function commit(action) {
    if (action === "build") canGenerate();

    const profiles = {},
      trials = {};
    for (const [i, row] of rows.entries()) {
      const [main, alt, alt2, dev] = [...row.querySelectorAll("select")].map(
        (x) => +x.value,
      );
      const gk = row.querySelector("[type=checkbox]").checked || main === 1;
      const p = P[i],
        target = +row.querySelector("[type=number]").value;
      if (action === "build" && !main)
        throw Error("Choose a primary role for " + p.name + ".");
      if (dev && kind({ main }, dev) === "primary")
        throw Error(
          p.name +
            " already plays that role as a primary. Choose a different development role.",
        );
      profiles[p.key] = { main, alt, alt2, gk, target, timePreference: p.timePreference };
      trials[p.key] = dev;
    }
    const settings = { mode: val("mode"), keeper: val("keeper") };
    if (
      action === "build" &&
      settings.mode === "Custom" &&
      Math.abs(
        Object.values(profiles).reduce((a, p) => a + p.target, 0) - n * total,
      ) > 0.001
    )
      throw Error(
        "Adjust your target budget to " +
          n * total +
          " minutes before previewing.",
      );
    settings.firstGK = settings.keeper === "Flexible" ? -1 : +val("firstGK");
    settings.secondGK =
      settings.keeper === "Halves" && count === 2 ? +val("secondGK") : -1;
    for (const key of halves) {
      if (keeperMode !== "Split" || settings.keeper !== "Halves" || !$("#" + key + "ReliefLabel"))
        continue;
      const relief = +val(key + "Relief");
      if (relief < 0) continue;
      if (settings[key] < 0 || settings[key] === relief)
        throw Error(
          "Choose two different keepers for a split half, or select None for a full half.",
        );
      settings[key + "Relief"] = relief;
      settings[key + "At"] = +val(key + "At");
    }
    for (const id of [
      settings.firstGK,
      settings.secondGK,
      settings.firstGKRelief,
      settings.secondGKRelief,
    ])
      if (id >= 0 && !profiles[P[id].key].gk)
        throw Error(
          "Check GK eligible for " + P[id].name + " or choose another keeper.",
        );
    Object.assign(settings, readStyle());
    settings.rest = +val("rest");
    settings.autoSubs = true;
    settings.subs = Math.min(n, Math.max(0, P.length - n));
    for (const k of [
      "start",
      "allowConsecutiveRests",
      "requireBothHalves",
    ])
      settings[k] = k === "allowConsecutiveRests" ? !$("#" + k).checked : $("#" + k).checked;

    settings.favorPrimary = true;
    settings.development = true;
    const changed = P.filter((p) => {
      const q = profiles[p.key];
      return (
        ["main", "alt", "alt2", "gk"].some((k) => q[k] !== p[k]) ||
        trials[p.key] !== (state.game.trials?.[p.key] || 0) ||
        (!state.game.profiles?.[p.key] &&
          !state.team.profiles?.[p.key] &&
          q.main)
      );
    });
    if (changed.length) {
      const dialog = document.createElement("dialog");
      dialog.innerHTML =
        "<form><h2>Save position changes?</h2><p>" +
        changed
          .map(
            (p) =>
              esc(p.name) +
              " · " +
              ["main", "alt", "alt2", "dev", "gk"]
                .map((k, i) => {
                  const v = k === "dev" ? trials[p.key] : profiles[p.key][k],
                    old = k === "dev" ? state.game.trials?.[p.key] || 0 : p[k];
                  return old === v
                    ? ""
                    : [
                        "Primary",
                        "Secondary 1",
                        "Secondary 2",
                        "Development",
                        "GK",
                      ][i] +
                        " " +
                        (k === "gk"
                          ? v
                            ? "yes"
                            : "no"
                          : (old ? "#" + old : "—") +
                            " → " +
                            (v ? "#" + v : "—"));
                })
                .filter(Boolean)
                .join(", "),
          )
          .join("<br>") +
        "</p><label><input type=radio name=scope checked value=game> This game only</label><label><input type=radio name=scope value=team> This game and future " +
        n +
        "v" +
        n +
        " games</label><p>Availability and minute targets stay with this game.</p><div class=row><button type=button>Cancel</button><button class=primary>Confirm</button></div></form>";
      document.body.append(dialog);
      dialog.onclose = () => dialog.remove();
      dialog.querySelector("button").onclick = () => dialog.close();
      dialog.querySelector("form").onsubmit = (e) => {
        e.preventDefault();
        const reuse = e.target.elements.scope.value === "team";
        dialog.close();
        finish(reuse);
      };
      dialog.showModal();
      return;
    }
    finish(false);
    function finish(reuse) {
      if (state.game !== game) return;
      if (action === "build") {
        const start = automaticStart(game);
        if (start >= S.length) {
          $("#problem").textContent = "No future shifts remain to replan.";
          return;
        }
        if (game.live && !confirm("Recalculate shifts " + (start + 1) + "–" + S.length +
          " (" + clock(S[start].start) + "–" + clock(total) +
          ")? Earlier shifts and actual minutes stay unchanged.")) return;
      }
      if (reuse)
        for (const p of changed) {
          const { target, timePreference, ...prefs } = profiles[p.key];
          saveRoles(state.team, p.key, { ...prefs, dev: trials[p.key] });
        }
      Object.assign(state.game, {
        profiles,
        trials,
        settings,
        roleSnapshot: true,
      });
      state.team.rotationPreferences = {
        ...state.team.rotationPreferences,
        [n]: { ...rotationPreferences(settings), ...readStyle() },
      };
      delete form.dataset.edited;
      change();
      if (action === "save") modal.close();
      else build(model());
    }
  }
  function submit(action) {
    try {
      commit(action);
    } catch (e) {
      rolesPanel.open = true;
      $("#problem").textContent = e.message;
      $("#problem").scrollIntoView({ block: "center" });
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    submit(e.submitter?.value || "build");
  };
}
