import { systems, positions, role } from "./formations.js";
import { screens, popup, state, $, main, esc } from "./shared.js";
import { change } from "./supabase.js";
export function home() {
  state.game = state.team = null;
  $("#crumbs").replaceChildren();
  $("#teamPicker").replaceChildren();
  $("#save").hidden = !state.dirty;
  main.innerHTML =
    "<section class=hero><h2>Which team?</h2>" +
    state.teams
      .map(
        (t, i) =>
          '<button class=wide data-action="pick" data-index="' +
          i +
          '">' +
          esc(t.name) +
          " · " +
          t.roster.length +
          " players</button>",
      )
      .join("") +
    '<button class=primary data-action="newTeam">+ New team</button> <button data-action="sample">Try sample team</button><p>Build a lineup freely. Sign in when you save or load teams.</p></section>';
}
export function pick(i) {
  state.team = state.teams[i];
  state.game = null;
  screens.draw();
}
const playerKey = (name) => name.trim().toLowerCase();

// Game player IDs index into names, rather than identifying a player globally.
// Compact the list only after remapping every reference in the current plan.
export function reconcileGameRoster(game, names, additions, canRemove) {
  const wanted = new Set(names.map(playerKey));
  const old = game.names;
  const next = [];
  const ids = old.map((name) => {
    if (canRemove && !wanted.has(playerKey(name))) return -1;
    return next.push(name) - 1;
  });
  const remap = (id) => ids[id] ?? -1;
  const remapList = (list) => [
    ...new Set((list || []).map(remap).filter((id) => id >= 0)),
  ];
  const removed = old.filter((_, i) => ids[i] < 0);

  if (removed.length) {
    let openPosition = false;
    for (const shift of game.shifts) {
      let removedStarter = false;
      for (const slot of shift.slots) {
        if (slot.id >= 0 && remap(slot.id) < 0) removedStarter = true;
        slot.id = remap(slot.id);
        slot.subs = remapList(slot.subs);
      }
      if (shift.locks) shift.locks = remapList(shift.locks);
      if (removedStarter) {
        openPosition = true;
        // A full-shift lock cannot be kept when one of its assignments is gone.
        if (shift.locked) shift.locked = false;
      }
    }
    if (openPosition) {
      // A partially filled plan is not ready for kickoff. Preserve the other
      // shifts while the coach replaces the missing player and rebuilds.
      if (!game.unplanned) game.rosterNeedsReplan = true;
      game.unplanned = true;
      state.shiftIndex = 0;
      state.fieldShifts = false;
    }
    for (const name of removed) {
      const key = game.n + ":" + name;
      if (game.profiles) delete game.profiles[key];
      if (game.trials) delete game.trials[key];
    }
    const settings = game.settings;
    if (settings) {
      for (const key of ["firstGK", "secondGK"]) {
        const relief = key + "Relief";
        if (settings[key] !== undefined) settings[key] = remap(settings[key]);
        if (settings[relief] !== undefined) {
          settings[relief] = settings[key] >= 0 ? remap(settings[relief]) : -1;
          if (settings[relief] < 0) delete settings[key + "At"];
        }
      }
    }
  }

  const addedKeys = new Set(next.map(playerKey));
  for (const name of additions) {
    const key = playerKey(name);
    if (!addedKeys.has(key)) {
      next.push(name);
      addedKeys.add(key);
    }
  }
  if (!removed.length && next.length === old.length) return false;
  game.names = next;
  if (game.out)
    game.out = game.out.filter(
      (x) => !next.includes(x) && wanted.has(playerKey(x)),
    );
  for (const name of removed) if (game.windows) delete game.windows["@" + name];

  game.updatedAt = new Date().toISOString();
  return true;
}

export function roster(fresh = false) {
  if (!fresh && !state.game) { rosterManager(); return; }

  let t = fresh
    ? {
        name: "",
        roster: [],
        kit: {
          style: "Solid",
          base: "#224ca8",
          trim: "#ffffff",
          view: "Jersey",
        },
        games: [],
        revision: 0,
      }
    : state.team;
  const game = fresh ? null : state.game;
  // A game that's already kicked off or has recorded minutes keeps its roster
  // snapshot. In particular, never reindex its actual minutes or live log.
  const canRemove =
    !!game && !game.live && !Array.isArray(game.playingTime?.actual);
  const choices = new Map();
  const parse = (text) =>
    text
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  const key = playerKey;
  const previous = new Set(t.roster.map(key));
  const included = new Set(game?.names.map(key) ?? []);
  const gameLabel = game
    ? (game.opp ? "vs " + game.opp + " · " : "") + game.date
    : "";
  popup(
    fresh ? "New team" : "Team roster",
    '<label>Team name<input required maxlength=80 name=name value="' +
      esc(t.name) +
      '"></label><label>Players · one unique name per line<textarea required rows=10 name=players>' +
      esc(t.roster.join("\n")) +
      "</textarea></label>" +
      (game
        ? '<div id="gameRemovals" aria-live="polite"></div><div id="gameAdditions"></div><p><small>' +
          (canRemove
            ? "Removing a name also removes that player from this game (" +
              esc(gameLabel) +
              "). Select any missing players to add them. Other games stay unchanged."
            : "Players removed from the team remain in this started or recorded game to protect its history. Other saved games stay unchanged.") +
          "</small></p>"
        : "<p><small>To update the available players for a game, open it and select Edit roster. Other saved games stay unchanged.</small></p>"),
    fresh ? "Create team" : "Apply roster",
    (d) => {
      let names = d.players
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      if (
        !names.length ||
        !d.name.trim() ||
        new Set(names.map(key)).size !== names.length
      ) {
        alert("Enter a team and unique player names.");
        return false;
      }
      if (game) {
        const additions = names.filter((name) => {
          const id = key(name);
          return !included.has(id) && (choices.get(id) ?? !previous.has(id));
        });
        reconcileGameRoster(game, names, additions, canRemove);
      }
      t.name = d.name.trim();
      t.roster = names;
      if (game?.roleSnapshot)
        for (const name of game.names) attachProfile(game, name);
      if (fresh) {
        state.teams.push(t);
        state.team = t;
        state.game = null;
      }
      // Reconciliation already updated all relevant shifts and the timestamp.
      // Do not run syncOpening: this would overwrite other saved assignments.
      change(false);
    },
  );

  if (!game) return;
  const input = $("dialog textarea");
  const panel = $("#gameAdditions");
  const removalsPanel = $("#gameRemovals");
  function refresh() {
    panel.replaceChildren();
    removalsPanel.replaceChildren();
    const listed = parse(input.value);
    if (canRemove) {
      const wanted = new Set(listed.map(key));
      const removedIds = game.names.flatMap((name, i) =>
        wanted.has(key(name)) ? [] : [i],
      );
      if (removedIds.length) {
        const note = document.createElement("p");
        const assigned = game.shifts.some((s) =>
          s.slots.some((p) => removedIds.includes(p.id)),
        );
        note.textContent =
          "Remove from this game: " +
          removedIds.map((id) => game.names[id]).join(", ") +
          "." +
          (assigned
            ? " Assigned positions will become open. Review and rebuild the sub plan before kickoff."
            : " Their backups and player selections will also be cleared.") +
          (game.settings?.mode === "Custom"
            ? " Review custom minute targets after the roster change."
            : "");
        removalsPanel.append(note);
      }
    }
    const seen = new Set(included);
    for (const name of listed) {
      const id = key(name);
      if (seen.has(id)) continue;
      seen.add(id);
      if (!panel.childElementCount) {
        const title = document.createElement("h3");
        title.textContent = "Add to this game";
        panel.append(title);
      }
      const label = document.createElement("label");
      label.style.display = "block";
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = choices.get(id) ?? !previous.has(id);
      check.onchange = () => choices.set(id, check.checked);
      label.append(check, " " + name);
      panel.append(label);
    }
  }
  input.oninput = refresh;
  refresh();
}

// Keep absences explicit. Only append to preserve all existing player indexes.
function missingFromGame(name) {
  return !state.game.names.some(
    (n) => n.trim().toLowerCase() === name.trim().toLowerCase(),
  );
}
export function benchOptions() {
  const buttons = state.team.roster
    .map((name, index) =>
      missingFromGame(name) && !state.game.out?.includes(name)
        ? '<button class="wide" data-action="addToGame" data-index="' +
          index +
          '">+ Add ' +
          esc(name) +
          "</button>"
        : "",
    )
    .join("");
  return buttons
    ? "<div><p>On the team but missing from this game</p>" + buttons + "</div>"
    : "";
}
export function addToGame(index) {
  const name = state.team.roster[index];
  if (!name || !state.game || !missingFromGame(name)) return;
  state.game.names.push(name);
  attachProfile(state.game, name);
  if (state.game.out) state.game.out = state.game.out.filter((x) => x !== name);
  change();
}

function attachProfile(g, name) {
  const key = g.n + ":" + name,
    profile = state.team.profiles?.[key];
  if (!profile || g.profiles?.[key]) return;
  const { main, alt, alt2, gk, dev } = profile;
  g.profiles ??= {};
  g.trials ??= {};
  g.profiles[key] = { main, alt, alt2, gk };
  g.trials[key] = dev || 0;
}

// Team-only editor: changes are staged until Done; saved games are untouched.
function rosterManager() {
  const t = state.team;
  let rows = t.roster.map(name => ({name, original:name, number:t.jerseyNumbers?.[name] || ""}));
  let format = t.games[0]?.n || 9;
  const profiles = structuredClone(t.profiles || {});
  const dialog = $("dialog");
  const draw = () => {
    const body = dialog.querySelector("#rosterRows");
    body.innerHTML = rows.map((r,i) => {
      const p = profiles[format+":"+r.name] || {};
      const chip = (v,c) => `<span class="rm-chip ${c}">${v ? esc("#"+v+" "+role(v,systems[format][0])) : "—"}</span>`;
      return `<tr draggable="true" data-row="${i}"><td><span aria-hidden="true">⠿</span></td><td><input aria-label="Jersey number for ${esc(r.name)}" data-number="${i}" type="number" min="0" max="99" value="${esc(r.number)}"></td><td><strong>${esc(r.name)}</strong></td><td>${chip(p.main,"primary-role")}</td><td>${chip(p.alt,"secondary-role")}${p.alt2?chip(p.alt2,"secondary-role"):""}</td><td>${chip(p.dev,"development-role")}</td><td><input type="checkbox" aria-label="Goalkeeper eligibility for ${esc(r.name)}" data-gk="${i}" ${p.gk||p.main===1?"checked":""}></td><td><button type="button" data-edit="${i}" aria-label="Edit ${esc(r.name)}">✎</button> <button type="button" class="rm-delete" data-remove="${i}" aria-label="Remove ${esc(r.name)}">🗑</button></td></tr>`;
    }).join("");
    dialog.querySelector("#rmCount").textContent = `Roster (${rows.length} players)`;
    body.querySelectorAll("[data-number]").forEach(e=>e.oninput=()=>rows[+e.dataset.number].number=e.value);
    body.querySelectorAll("[data-gk]").forEach(e=>e.onchange=()=>{const k=format+":"+rows[+e.dataset.gk].name; profiles[k]={...profiles[k],gk:e.checked||profiles[k]?.main===1}; draw();});
    body.querySelectorAll("[data-remove]").forEach(e=>e.onclick=()=>{const i=+e.dataset.remove;if(confirm(`Remove ${rows[i].name} from the team? Saved games stay unchanged.`)){rows.splice(i,1);draw();}});
    body.querySelectorAll("[data-edit]").forEach(e=>e.onclick=()=>edit(+e.dataset.edit));
    let from;
    body.querySelectorAll("tr").forEach(e=>{e.ondragstart=ev=>{from=+e.dataset.row;ev.dataTransfer.setData("text/plain",String(from));};e.ondragover=ev=>ev.preventDefault();e.ondrop=ev=>{ev.preventDefault();if(from===undefined)return;rows.splice(+e.dataset.row,0,rows.splice(from,1)[0]);draw();};});
  };
  const add = text => {const names=text.split(/\n/).map(x=>x.trim()).filter(Boolean);const seen=new Set(rows.map(r=>playerKey(r.name)));for(const name of names){if(!seen.has(playerKey(name))){rows.push({name,original:null,number:""});seen.add(playerKey(name));}}draw();};
  function edit(i) {
    const r=rows[i], p=profiles[format+":"+r.name]||{}, panel=dialog.querySelector("#rmEdit");
    const nums=[...new Set(systems[format].flatMap(f=>positions(f).map(x=>x.number)))].sort((a,b)=>a-b);
    panel.hidden=false;
    panel.innerHTML=`<h3>Edit ${esc(r.name)}</h3>${["main","alt","alt2","dev"].map((k,j)=>`<label>${["Primary","Secondary 1","Secondary 2","Development"][j]}<select data-role="${k}"><option value="0">Not set</option>${nums.filter(v=>!j||v!==1).map(v=>`<option value="${v}" ${p[k]===v?"selected":""}>${esc("#"+v+" "+role(v,systems[format][0]))}</option>`).join("")}</select></label>`).join("")}<button type="button" id="rmCancelEdit">Cancel</button> <button type="button" class="primary" id="rmSaveEdit">Save positions</button>`;
    panel.querySelector("#rmCancelEdit").onclick=()=>{panel.hidden=true;};
    panel.querySelector("#rmSaveEdit").onclick=()=>{const next=Object.fromEntries([...panel.querySelectorAll("select")].map(e=>[e.dataset.role,+e.value]));const vals=Object.values(next).filter(Boolean);if(new Set(vals).size!==vals.length|| (next.dev&&[[2,3],[4,5]].some(pair=>pair.includes(next.dev)&&pair.includes(next.main)))){alert("Choose distinct roles and a different development position.");return;}profiles[format+":"+r.name]={...next,gk:!!p.gk||next.main===1};panel.hidden=true;draw();};
  }
  popup("Team Roster", `<div class="rm"><p>Manage your team and player profiles.</p><label>Team name<input required maxlength="80" name="name" value="${esc(t.name)}"></label><div class="row rm-head"><h3 id="rmCount"></h3><select id="rmFormat" aria-label="Game format">${[5,7,9,11].map(n=>`<option value="${n}" ${n===format?"selected":""}>${n}v${n}</option>`).join("")}</select><button type="button" id="rmPaste">Paste list</button><button type="button" class="primary" id="rmAdd">+ Add player</button></div><div id="rmInput" hidden></div><div class="rm-scroll"><table><thead><tr><th></th><th>#</th><th>Player</th><th>Primary</th><th>Secondary</th><th>Development</th><th>GK</th><th></th></tr></thead><tbody id="rosterRows"></tbody></table></div><div id="rmEdit" hidden></div><p><small>Drag to reorder. Edit a player to set positions, jersey number and GK eligibility. Saved games stay unchanged.</small></p></div>`,"Done",d=>{if(!rows.length||!d.name.trim()){alert("Enter a team name and at least one player.");return false;}if(!dialog.querySelector("#rmEdit").hidden||!dialog.querySelector("#rmInput").hidden){alert("Finish or cancel the open edit first.");return false;}for(const g of t.games)if(!g.roleSnapshot){g.profiles??={};g.trials??={};for(const name of g.names){const k=g.n+":"+name,p=t.profiles?.[k];if(p&&!Object.hasOwn(g.profiles,k)){const {main,alt,alt2,gk,dev}=p;g.profiles[k]={main,alt,alt2,gk};g.trials[k]=dev||0;}}g.roleSnapshot=true;}t.name=d.name.trim();t.roster=rows.map(r=>r.name);t.profiles=profiles;t.jerseyNumbers=Object.fromEntries(rows.filter(r=>r.number!=="").map(r=>[r.name,r.number]));change(false);});
  const input = dialog.querySelector("#rmInput");
  function entry(bulk){input.hidden=false;input.innerHTML=`<label>${bulk?"One player name per line":"Player name"}${bulk?'<textarea rows="4"></textarea>':'<input maxlength="80">'}</label><button type="button" id="rmEntryCancel">Cancel</button> <button type="button" class="primary" id="rmEntryAdd">Add</button>`;const field=input.querySelector("input,textarea");field.focus();input.querySelector("#rmEntryCancel").onclick=()=>input.hidden=true;input.querySelector("#rmEntryAdd").onclick=()=>{if(!field.value.trim())return;add(field.value);input.hidden=true;};}
  dialog.querySelector("#rmAdd").onclick=()=>entry(false);dialog.querySelector("#rmPaste").onclick=()=>entry(true);dialog.querySelector("#rmFormat").onchange=e=>{format=+e.target.value;dialog.querySelector("#rmEdit").hidden=true;draw();};draw();
}
