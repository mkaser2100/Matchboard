import { state, main, positionNumber, roleFor } from './shared.js';
const el = (tag, text, cls) => { const n = document.createElement(tag); if(text != null) n.textContent = text; if(cls) n.className = cls; return n; };
export function minuteColor(value,total) { const ratio = total > 0 ? value/total : 0; return ratio >= .75 ? 'high' : ratio >= .625 ? 'medium' : 'low'; }
export function shiftChanges(game,index,number) {
 const now=game.shifts[index], prev=game.shifts[index-1];
 const entries=s=>s.slots.map((p,i)=>({id:p.id,number:number(i,s)})).filter(p=>Number.isInteger(p.id)&&p.id>=0&&p.id<game.names.length);
 const a=entries(now), b=prev?entries(prev):[];
 return {off:b.filter(p=>!a.some(q=>q.id===p.id)),on:a.filter(p=>!b.some(q=>q.id===p.id)),moves:a.flatMap(p=>{const old=b.find(q=>q.id===p.id);return old&&old.number!==p.number?[{...p,from:old.number}]:[];})};
}
const clock = m => {const s=Math.round(m*60);return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
let lastGame, lastShift, expanded=new Map();
function addNewGameOption(){
 const menu=[...main.querySelectorAll('.heading .menu')].find(m=>m.querySelector('summary')?.textContent.trim()==='Game options');
 if(!menu || menu.querySelector('[data-action="newGame"]')) return;
 const items=menu.querySelector('div');
 if(!items)return;
 const button=el('button','+ New game','mb-new-game');
 button.type='button';
 button.dataset.action='newGame';
 items.prepend(button);
}
function enhance(){
 addNewGameOption();
 const g=state.game, layout=main.querySelector('.layout');
 if(!g||!layout)return;
 const sections=[...layout.querySelectorAll('aside > section')];
 const mins=sections.find(s=>s.querySelector('h3')?.textContent==='Planned minutes');
 if(mins&&!mins.classList.contains('mb-minute-colors')){
  mins.classList.add('mb-minute-colors');
  mins.querySelectorAll('progress').forEach((p,i)=>{p.dataset.level=minuteColor(p.value,p.max);p.setAttribute('aria-label',`${g.names[i]}: ${p.value} of ${p.max} minutes`);});
  const legend=el('div',null,'mb-minute-legend');
  for(const [level,label] of [['low','Under 62.5%'],['medium','62.5–<75%'],['high','75%+']]){const item=el('span',label);item.dataset.level=level;legend.append(item);}
  mins.append(legend,el('small','Colors indicate share of match played, not target achievement.'));
 }
 const old=sections.find(s=>s.querySelector('h3')?.textContent==='Sub plan');
 if(!old)return;
 if(lastGame!==g){expanded=new Map();lastGame=g;lastShift=undefined;}
 if(lastShift!==state.shiftIndex){expanded.set(state.shiftIndex,true);lastShift=state.shiftIndex;}
 const panel=el('section',null,'mb-sub-timeline');
 const header=el('div',null,'mb-sub-header');header.append(el('h3','Substitution plan'),el('small',`${g.n}v${g.n} · ${g.total} min`));panel.append(header);
 const role=(n,s)=>`#${n} · ${roleFor(n,s)}`;
 let half=-1;
 g.shifts.forEach((s,i)=>{
  const h=Number(g.halves!==1 && s.start>=g.total/2);if(h!==half){panel.append(el('h4',g.halves===1?'Full game':h?'Second half':'First half','mb-half'));half=h;}
  const c=shiftChanges(g,i,positionNumber), d=el('details',null,'mb-shift');
  const active=i===state.shiftIndex; if(active)d.classList.add('mb-current');
  d.open=expanded.get(i)??(i===1||active);
  const summary=el('summary');summary.append(el('strong',clock(s.start)),el('span',`Shift ${i+1}${active?' · Selected':''}`),el('small',i===0?'Starting lineup':`${c.on.length} on · ${c.off.length} off${c.moves.length?` · ${c.moves.length} moves`:''}`));d.append(summary);
  const grid=el('div',null,'mb-sub-grid');
  const group=(title,cls,items,describe)=>{const col=el('div',null,`mb-sub-group ${cls}`);col.append(el('h5',title));if(!items.length)col.append(el('small','None'));for(const p of items){const row=el('div',null,'mb-sub-person');row.append(el('strong',g.names[p.id]));const desc=describe(p);if(desc)row.append(el('small',desc));col.append(row);}grid.append(col);};
  if(i===0){group('Starting players','mb-on',c.on,p=>role(p.number,s));grid.classList.add('mb-starting');}
  else if(!c.on.length&&!c.off.length&&!c.moves.length)grid.append(el('p','No changes'));
  else {group('↓ Coming off','mb-off',c.off,p=>role(p.number,g.shifts[i-1]));group('↑ Going on','mb-on',c.on,p=>role(p.number,s));group('↔ Position changes','mb-move',c.moves,p=>`${role(p.from,g.shifts[i-1])} → ${role(p.number,s)}`);}
  d.append(grid);d.addEventListener('toggle',()=>{if(d.isConnected&&state.game===g)expanded.set(i,d.open);});panel.append(d);
 });
 old.remove();layout.after(panel);
}
export function installMatchView(){enhance();new MutationObserver(enhance).observe(main,{childList:true,subtree:true});}
