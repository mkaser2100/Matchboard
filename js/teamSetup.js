// Extend only new-team onboarding; existing roster and game editing stay intact.
export * from "./teams.js?v=autosave1";
import { roster as existingRoster } from "./teams.js?v=autosave1";
import { systems, positions, role } from "./formations.js";
import { state, modal, esc } from "./shared.js";
import { change } from "./supabase.js";

export function roster(fresh = false) {
  if (!fresh) return existingRoster(fresh);
  let name = "", text = "", format = 0, formation = "", names = [];
  const drafts = new Map();
  const keys = ["main", "alt", "alt2", "dev"];
  const labels = ["Primary", "Secondary 1", "Secondary 2", "★ Development"];
  const key = player => `${format}:${player}`;
  const close = () => modal.close();
  function render(step, body, action) {
    modal.innerHTML = `<form class="team-setup ${step === 2 ? 'team-setup-roles' : ''}" novalidate><div class="row"><h2>New team</h2><button type="button" id="tsClose" aria-label="Close">×</button></div><small>Step ${step} of 2 · ${step === 1 ? 'Team details' : 'Player positions & playing time'}</small>${body}<p id="tsError" role="alert"></p><div class="ts-actions"><button type="button" id="tsBack">${step === 1 ? 'Cancel' : '← Back'}</button><button class="primary" type="submit">${action}</button></div></form>`;
    modal.querySelector('#tsClose').onclick = close;
    modal.scrollTop = 0;
    if (!modal.open) modal.showModal();
    return modal.querySelector('form');
  }
  function fail(form, message, field) {
    form.querySelector('#tsError').textContent = message;
    if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
  }
  function details() {
    const form = render(1, `<label>Team name<input name="name" maxlength="80" value="${esc(name)}"></label><label>Game format<select name="format"><option value="0">Select format…</option>${[5,7,9,11].map(n=>`<option value="${n}" ${format===n?'selected':''}>${n}v${n}</option>`).join('')}</select></label><label>Preferred formation<select name="formation"></select><small>Player positions will match this formation.</small></label><label>Players · one unique name per line<textarea name="players" rows="8">${esc(text)}</textarea></label>`, 'Next →');
    const updateFormation = () => {
      const choices = systems[+form.elements.format.value] || [];
      const select = form.elements.formation;
      const previous = select.value || formation;
      select.replaceChildren(...choices.map(f => new Option(f, f)));
      select.disabled = !choices.length;
      if (choices.includes(previous)) select.value = previous;
    };
    form.elements.format.onchange = updateFormation;
    updateFormation();
    form.querySelector('#tsBack').onclick = close;
    form.onsubmit = e => {
      e.preventDefault();
      name = form.elements.name.value.trim(); text = form.elements.players.value;
      format = +form.elements.format.value; formation = form.elements.formation.value;
      names = text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
      if (!name || name.length > 80) return fail(form,'Enter a team name (up to 80 characters).',form.elements.name);
      if (!systems[format]) return fail(form,'Select a game format.',form.elements.format);
      if (!systems[format].includes(formation)) return fail(form,'Select a preferred formation.',form.elements.formation);
      if (!names.length || new Set(names.map(s=>s.toLowerCase())).size !== names.length) return fail(form,'Enter at least one player and use unique names.',form.elements.players);
      roles();
    };
  }
  function roles() {
    const nums = positions(formation).map(p=>p.number).sort((a,b)=>a-b);
    const form = render(2, `<h3>${esc(name)} · ${format}v${format} · ${esc(formation)}</h3><p>Assign a primary position to every player and mark at least one goalkeeper eligible. Secondary and development positions are optional.</p><div class="ts-scroll"><table><thead><tr><th>Player</th>${labels.map(l=>`<th>${l}</th>`).join('')}<th>GK eligible</th><th>Playing time</th></tr></thead><tbody>${names.map((player,i)=>{const p=drafts.get(formation+":"+key(player))||{};return `<tr><th scope="row">${esc(player)}</th>${keys.map((k,j)=>`<td><select data-role="${k}" aria-label="${esc(player)} · ${labels[j]}"><option value="0">—</option>${nums.filter(n=>j===0||n!==1).map(n=>`<option value="${n}" ${p[k]===n?'selected':''}>${esc('#'+n+' '+role(n,formation))}</option>`).join('')}</select></td>`).join('')}<td><input type="checkbox" aria-label="${esc(player)} · GK eligible" ${p.gk||p.main===1?'checked':''}></td><td><select data-time-preference aria-label="${esc(player)} · Playing time preference">${[["more","More playing time"],["standard","Standard playing time"],["less","Less playing time"]].map(([v,l])=>`<option value="${v}" ${(p.timePreference||"standard")===v?"selected":""}>${l}</option>`).join('')}</select></td></tr>`;}).join('')}</tbody></table></div><small>Positions are saved to the roster for this format. Playing time preferences are used for suggested minutes in Balanced and Custom plans.</small>`, 'Create team');
    const rows = [...form.querySelectorAll('tbody tr')];
    function read() {
      return rows.map((row,i)=>{
        const p=Object.fromEntries([...row.querySelectorAll('select[data-role]')].map(s=>[s.dataset.role,+s.value]));
        p.gk=row.querySelector('input').checked||p.main===1;
        p.timePreference=row.querySelector('[data-time-preference]').value;
        drafts.set(formation+":"+key(names[i]),p); return p;
      });
    }
    function sync() {
      rows.forEach(row=>{const primary=row.querySelector('[data-role=main]'),gk=row.querySelector('input');gk.disabled=+primary.value===1;if(gk.disabled)gk.checked=true;});
      read();
    }
    form.onchange=e=>{e.target.removeAttribute('aria-invalid');sync();}; sync();
    form.querySelector('#tsBack').onclick=()=>{read();details();};
    form.onsubmit=e=>{
      e.preventDefault(); const profiles=read();
      for (const [i,p] of profiles.entries()) {
        const field=rows[i].querySelector('[data-role=main]');
        if (!nums.includes(p.main)) return fail(form,`Choose a primary position for ${names[i]}.`,field);
        const vals=keys.map(k=>p[k]).filter(Boolean);
        if(new Set(vals).size!==vals.length || (p.dev&&[[2,3],[4,5]].some(pair=>pair.includes(p.dev)&&pair.includes(p.main)))) return fail(form,`Choose distinct positions and a different development position for ${names[i]}.`,field);
      }
      if (!profiles.some(p=>p.gk)) return fail(form,'Mark at least one player as goalkeeper eligible.',rows[0].querySelector('input'));
      const team={name,roster:[...names],kit:{style:'Solid',base:'#224ca8',trim:'#ffffff',view:'Jersey'},games:[],revision:0,lastGameFormat:format,rosterFormat:format,preferredFormations:{[format]:formation},profiles:Object.fromEntries(names.map((player,i)=>[key(player),(({timePreference,...roles})=>roles)(profiles[i])])),timePreferences:Object.fromEntries(names.map((player,i)=>[player,profiles[i].timePreference]))};
      state.teams.push(team); state.team=team; state.game=null; state.shiftIndex=0;
      close(); change(false);
    };
  }
  details();
}

