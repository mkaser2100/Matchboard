import { state, esc, popup, main } from "./shared.js";
import { systems, positions, role } from "./formations.js";
import { change, undoable } from "./supabase.js";
const formats = [5, 7, 9, 11];

// Older teams may have a preferred formation or player roles but no roster
// format preference. Never infer this preference from the currently open game.
function initialRosterFormat(t) {
  if (formats.includes(Number(t.rosterFormat))) return Number(t.rosterFormat);
  const preferred = formats.filter(n =>
    systems[n].includes(t.preferredFormations?.[n]));
  if (preferred.length === 1) return preferred[0];
  const configured = formats.filter(n =>
    Object.keys(t.profiles || {}).some(key => key.startsWith(n + ":")));
  return configured.length === 1 ? configured[0] : 9;
}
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
const keys = ["main", "alt", "alt2", "dev"];
const normalize = name => name.trim().toLowerCase();
const short = {1:"GK",2:"LW",3:"RW",4:"LCB",5:"RCB",6:"CDM",7:"RW",8:"CM",9:"ST",10:"CAM",11:"LW"};
function freezeGames(t) {
  for (const g of t.games) if (!g.roleSnapshot) snapshot(g);
}
export function renderRoster() {
  const t = state.team, n = initialRosterFormat(t);
  // Save an initial preference once for existing teams, independently of games.
  if (t.rosterFormat !== n) {
    t.rosterFormat = n;
    change(false);
    return;
  }
  const chip = (v, type) => v ? `<span class="rp-chip ${type}" title="${esc(role(v,systems[n][0]))}">#${v} ${esc(short[v] || role(v,systems[n][0]))}</span>` : "";
  main.innerHTML = `<section class="rp"><div class="rp-heading"><div><h2>Team Roster</h2><small>${t.roster.length} players</small></div><button class="primary" id="rpAdd">+ Add player</button></div>
  <div class="rp-tools"><select id="roleFormat" aria-label="Game format">${[5,7,9,11].map(v=>`<option value="${v}" ${v===n?"selected":""}>${v}v${v}</option>`).join("")}</select></div>
  <div class="rp-list">${[...t.roster].sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:"base"})).map(name=>{const p=t.profiles?.[n+":"+name]||{};return `<button class="rp-player" data-player="${esc(name)}" aria-label="Edit ${esc(name)}"><span class="rp-number">${esc(t.jerseyNumbers?.[name] ?? "—")}</span><span class="rp-info"><strong>${esc(name)}</strong><span class="rp-chips">${chip(p.main,"primary-role")}${chip(p.alt,"secondary-role")}${chip(p.alt2,"secondary-role")}${chip(p.dev,"development-role")}${p.gk||p.main===1?'<span class="rp-chip keeper-role">GK eligible</span>':""}${!p.main?'<small>Primary not set</small>':""}</span></span><span aria-hidden="true" class="rp-chevron">›</span></button>`;}).join("") || '<p class="rp-empty">Add your first player to get started.</p>'}</div>
  <div class="rp-legend"><span class="primary-role">● Primary</span><span class="secondary-role">● Secondary</span><span class="development-role">● Development</span></div><p><small>Player defaults apply to new games. Existing games retain their saved lineups and roles.</small></p><div class="row"><button id="rpTeam">Edit team name</button>${state.game?'<button data-action="resumeGame">Back to game</button>':""}</div></section>`;
  main.querySelector("#roleFormat").onchange = e => {
    const value = Number(e.target.value);
    if (!formats.includes(value) || t.rosterFormat === value) return;
    const focused = document.activeElement === e.target;
    t.rosterFormat = value;
    change(false);
    if (focused) main.querySelector("#roleFormat")?.focus({preventScroll: true});
  };
  main.querySelector("#rpAdd").onclick=()=>editPlayer(t,n);
  main.querySelectorAll("[data-player]").forEach(b=>b.onclick=()=>editPlayer(t,n,b.dataset.player));
  main.querySelector("#rpTeam").onclick=()=>popup("Edit team name",`<label>Team name<input name="name" required maxlength="80" value="${esc(t.name)}"></label>`,"Save team name",d=>{if(!d.name.trim())return false;t.name=d.name.trim();change(false);});
}
function editPlayer(t,n,original) {
  const p=t.profiles?.[n+":"+original]||{}, nums=[...new Set(systems[n].flatMap(f=>positions(f).map(x=>x.number)))].sort((a,b)=>a-b);
  const groups=[["Goalkeeper",[1]],["Defense",[4,5,...(n===11?[2,3]:[])]],["Midfield",[6,8,10,...(n!==11?[2,3]:[])]],["Attack",[7,9,11]]];
  const field=(k,title,help)=>`<label class="rp-field ${k}"><strong>${title}</strong><small>${help}</small><select name="${k}"><option value="0">Not assigned</option>${groups.map(([g,rs])=>{const options=rs.filter(v=>(nums.includes(v)||p[k]===v)&&(k==="main"||v!==1)).map(v=>`<option value="${v}" ${p[k]===v?"selected":""}>${esc("#"+v+" "+role(v,systems[n][0]))}</option>`).join("");return options?`<optgroup label="${g}">${options}</optgroup>`:"";}).join("")}</select></label>`;
  popup(original?"Edit player":"Add player",`<div class="rp-editor"><div class="rp-fields"><label>Player name<input name="name" required maxlength="80" value="${esc(original||"")}"></label><label>Jersey #<input name="number" type="number" min="0" max="99" step="1" value="${esc(t.jerseyNumbers?.[original]??"")}"></label></div>${field("main","Primary position","Where the player is strongest.")}${field("alt","Secondary position","Another position the player can comfortably play.")}<div id="rpSecond" ${p.alt2?"":"hidden"}>${field("alt2","Second secondary position","Optional.")}<button type="button" id="rpRemoveSecond">Remove secondary position</button></div><button type="button" id="rpAddSecond" ${p.alt2?"hidden":""}>+ Add secondary position</button>${field("dev","Development position","A position the player is learning.")}<label class="rp-keeper"><span><strong>Goalkeeper eligible</strong><small>Include in goalkeeper rotations.</small></span><input type="checkbox" name="gk" ${p.gk||p.main===1?"checked":""}></label><label class="rp-field"><strong>Playing time preference</strong><small>Used for suggested minutes in Balanced and Custom plans.</small><select name="timePreference">${[["more","More playing time"],["standard","Standard playing time"],["less","Less playing time"]].map(([v,l])=>`<option value="${v}" ${(t.timePreferences?.[original]||"standard")===v?"selected":""}>${l}</option>`).join("")}</select></label><p id="rpError" role="alert"></p></div>`,"Save player",d=>{
    const name=d.name.trim(), next=Object.fromEntries(keys.map(k=>[k,+d[k]])), vals=Object.values(next).filter(Boolean);
    const error=msg=>{document.querySelector("#rpError").textContent=msg;return false;};
    if(!name)return error("Enter a player name.");
    if(t.roster.some(x=>x!==original&&normalize(x)===normalize(name)))return error("A player with that name already exists.");
    if(new Set(vals).size!==vals.length|| (next.dev&&[[2,3],[4,5]].some(pair=>pair.includes(next.dev)&&pair.includes(next.main))))return error("Choose distinct roles and a different development position group.");
    freezeGames(t);t.profiles??={};t.jerseyNumbers??={};
    if(original!==undefined&&original!==name){for(const f of [5,7,9,11]){const old=f+":"+original;if(Object.hasOwn(t.profiles,old)){t.profiles[f+":"+name]=t.profiles[old];delete t.profiles[old];}}delete t.jerseyNumbers[original];t.roster[t.roster.indexOf(original)]=name;}else if(original===undefined)t.roster.push(name);
    t.profiles[n+":"+name]={...p,...next,gk:!!d.gk||next.main===1};
    t.timePreferences??={}; if(original!==undefined&&original!==name) delete t.timePreferences[original];
    Object.defineProperty(t.timePreferences,name,{value:d.timePreference||"standard",enumerable:true,writable:true,configurable:true});
    if(d.number!=="")Object.defineProperty(t.jerseyNumbers,name,{value:d.number,writable:true,enumerable:true,configurable:true});else delete t.jerseyNumbers[name];change(false);
  });
  const dialog=document.querySelector("dialog"), form=dialog.querySelector("form"), editor=form.querySelector(".rp-editor"), save=form.querySelector("button.primary");
  const removeSecond=()=>{form.elements.alt2.value="0";editor.querySelector("#rpSecond").hidden=true;editor.querySelector("#rpAddSecond").hidden=false;};
  editor.querySelector("#rpRemoveSecond").onclick=removeSecond;
  editor.querySelector("#rpAddSecond").onclick=()=>{editor.querySelector("#rpSecond").hidden=false;editor.querySelector("#rpAddSecond").hidden=true;form.elements.alt2.focus();};
  const sync=()=>{const mainRole=+form.elements.main.value;form.elements.gk.disabled=mainRole===1;if(mainRole===1)form.elements.gk.checked=true;for(const k of keys){const selected=+form.elements[k].value;for(const opt of form.elements[k].options){const v=+opt.value;opt.disabled=!!v&&v!==selected&&keys.some(other=>other!==k&&+form.elements[other].value===v);}}};
  form.addEventListener("change",sync);editor.querySelector("#rpRemoveSecond").addEventListener("click",sync);sync();
  if(original!==undefined){const remove=document.createElement("button");remove.type="button";remove.className="rp-remove";remove.textContent="Remove from team";remove.onclick=()=>{if(!confirm(`Remove ${original} from the team? Saved games stay unchanged.`))return;const before=structuredClone({roster:t.roster,profiles:t.profiles,jerseyNumbers:t.jerseyNumbers,timePreferences:t.timePreferences});freezeGames(t);t.roster=t.roster.filter(x=>x!==original);for(const f of [5,7,9,11])if(t.profiles)delete t.profiles[f+":"+original];if(t.jerseyNumbers)delete t.jerseyNumbers[original];if(t.timePreferences)delete t.timePreferences[original];dialog.close();change(false);undoable(`${original} removed.`,()=>{if(state.teams.includes(t)&&!t.roster.includes(original)){for(const k of Object.keys(before)){if(k==="roster")t.roster.splice(Math.min(before.roster.indexOf(original),t.roster.length),0,original);else if(before[k]){t[k]??={};for(const [key,value] of Object.entries(before[k]))if(key===original||key.endsWith(":"+original))t[k][key]=value;}}}});};save.after(remove);}
  form.elements.name.focus();
}
export function saveRoles(t, key, p) {
  for (const g of t.games)
    if (!g.roleSnapshot && g.names.some((name) => g.n + ":" + name === key))
      snapshot(g);
  t.profiles ??= {};
  t.profiles[key] = p;
}

