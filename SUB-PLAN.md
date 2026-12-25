# Rotation planner

## Model
`playerProfiles.js` builds a game-specific model from shifts, player profiles, availability, backups, locks and settings. `optimizer.js` assigns players to roles by shift; `solveWorker.js` runs HiGHS locally in WebAssembly. The solver model excludes player names from its mathematical variables. `subPlan.js` manages previews and acceptance; `minuteReview.js` explains target variance.

## Playing time strategy
Equal targets each available player's proportional share of field minutes per shift. Balanced uses the same baseline when all preferences are standard; when any preference differs, suggested minutes allocate whole shifts to the lowest accumulated time divided by weight (more 1.25, standard 1, less 0.75; ties by player order). Preferences come from game profiles, then team preferences, then standard. Custom uses explicit targets; the UI checks the budget. Equal and Custom emphasize minute error; Balanced allows a softer tactical blend. Targets are not hard guarantees. Actual live credit can adjust planned totals for replanning.

## Rotation presets
| Style | Secondary/development cap | Primary outfield goal | Playing streak goal | Continuity | Backups |
|---|---:|---:|---:|---|---|
| Competitive | 1 (flexible) | 90% | 4 | Yes | Yes |
| Balanced | 2 | 70% | 3 | Yes | Yes |
| Development | 4 | 50% | 2 | No | Yes |

Caps and streak goals are bounded by shift count. Competitive's nominal cap can be relaxed to preserve mandatory participation. Primary percentage, streak, continuity and backup preferences are optimization goals, not promises. Legacy settings may differ from presets.

## Constraints and eligibility
- Fill every field slot with a distinct available player; approved roles and goalkeeper eligibility apply.
- #2/#3 and #4/#5 are interchangeable for approved primary/secondary roles; development uses its exact number and requests at most one shift.
- Preserve fixed shifts, individual locks and the opening lineup when requested. During live play, started/confirmed shifts are frozen.
- Full-game keeper remains in goal; Halves permits changes at halftime or approved relief boundaries; Flexible allows shift-boundary changes. Halves requires a compatible schedule. Auto selections still require eligibility. At halftime, the outgoing and incoming keepers may move directly between goal and approved outfield positions without resting. During a half (including the midpoint of a single-period game), any keeper change requires the incoming keeper to sit the previous shift and the outgoing keeper to sit the following shift. The same small numerical tolerance is used when identifying halftime, selecting handoff boundaries, and validating plans.
- Default maximum consecutive bench shifts is one; explicit legacy/configured exceptions can allow more. Both-halves participation defaults on. Rest streaks cross halftime; availability must be considered.
- Automatic substitution goal is bench size capped at field size. Legacy manual settings may remain supported; strict rest mode raises a manual goal below bench size. The goal is a preference, not a hard substitution count.
- Goalkeeper time counts toward total minutes; primary percentage uses outfield minutes. A keeper playing one half may need outfield shifts in the other half to satisfy rest and participation rules.

## Validation and failure
`hardIssues` checks candidate rows, including fixed assignments, role eligibility, keeper handoffs and rotation violations. The preview must pass mandatory checks before acceptance. The solver can return a valid incumbent without proving optimality; diagnostic candidates are not applied. Review eligibility, locks, keeper assignments and availability before relaxing rules. Never silently bypass mandatory constraints.

## Persistence
Game-specific settings and role snapshots preserve historical plans. Team/format preferences can seed future games. Profiles are keyed by format and player name; verify after renaming or changing formats. Preview generation is distinct from applying a plan. Accepted changes use the workspace autosave flow.
