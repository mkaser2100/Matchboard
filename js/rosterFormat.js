// Preserve the existing roster editor and initialize its format from onboarding.
export * from "./roles.js?v=autosave1";
import { renderRoster as original } from "./roles.js?v=autosave1";
import { state, main } from "./shared.js";
const initialized = new WeakSet();
export function renderRoster() {
  original();
  const team = state.team;
  if (!team || initialized.has(team)) return;
  initialized.add(team);
  if (team.games.length || ![5,7,9,11].includes(team.lastGameFormat)) return;
  const select = main.querySelector('#roleFormat');
  if (select && +select.value !== team.lastGameFormat) {
    select.value = String(team.lastGameFormat);
    select.dispatchEvent(new Event('change', {bubbles:true}));
  }
}
