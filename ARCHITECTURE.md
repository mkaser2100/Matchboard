# Architecture

## Overview
GitHub Pages serves static HTML, CSS and native ES modules. Browser state drives the coaching workspace. The rotation model is sent to a local worker running HiGHS WASM; results return to the preview and validation layer. Local storage checkpoints the workspace; Supabase Auth and PostgreSQL provide account synchronization.

## Module map
| Module under js/ | Responsibility |
|---|---|
| app.js | Application entry and screen coordination |
| shared.js | Shared state, helpers and UI primitives |
| teams.js | Team and roster workflows |
| games.js | Game creation, editing and deletion |
| availability.js | Player availability |
| formations.js | Formation definitions |
| jerseys.js | Player appearance |
| lineup.js | Lineup editing |
| matchView.js | Match presentation |
| coaching.js | Coaching workspace coordination |
| gameDay.js | Live game workflow |
| playingTime.js | Playing time history and review |
| schedule.js | Shift scheduling |
| roles.js | Role profile persistence |
| playerProfiles.js | Planner model, settings and profile UI |
| optimizer.js | Targets, constraints, scoring and validation |
| solveWorker.js | Worker/solver integration |
| subPlan.js | Plan generation, preview, matrix and acceptance |
| substitutions.js | Substitution workflows |
| minuteReview.js | Minute targets and variance review |
| supabase.js | Auth, local checkpoints, cloud queue and Undo |

CSS: `styles.css` (base), `coach.css`, `matchView.css`, `playingTime.css`, `roster.css`, `workspaceNav.css` (feature styles). `index.html` is the entry point. Vendor assets include `highs.mjs`, `highs.wasm`, `supabase.js` and licenses. Keep compatible vendor files together.

## Data and lifecycle
The workspace contains teams and games. Games hold names, shifts, slots, backups, locks, profiles, trials, settings and optional live/actual history. Player indices reference the game-specific names array; preserve references when editing rosters. Profiles use format:name keys. Team preferences can seed new games, while snapshots protect historical games. Successful creation stores team-scoped `gameSetupPreferences` by format and `lastGameFormat` in the existing workspace JSON; older workspaces fall back to the latest created game for the relevant format. The New game form keeps its availability and format drafts locally until creation, and availability starts fresh for each game. The planner model maps each shift to elapsed start/end minutes, roles, player indices and locks; availability is computed per player/shift. Candidate rows are validated before acceptance. Live replanning freezes elapsed/started shifts and uses logged minute credit.

## Persistence
`change()` updates game metadata where appropriate, marks state dirty, schedules a save and redraws. `checkpoint()` writes revision and teams to `matchboard.draft.v3:<owner-or-guest>` in localStorage. The cloud queue debounces by 800 ms, serializes writes, and retries scheduling on reconnect. Revision conflicts stop automatic overwrite and preserve local edits. A failed local checkpoint must not be represented as a successful local save. Auth storage is session-based unless Remember me is enabled. Undo is a temporary callback, not durable history; a new toast replaces the previous one, and its ten-second dismissal pauses on hover/focus.

## Security boundaries
The browser is untrusted. Supabase Auth identifies users; database RLS must enforce ownership independently of UI. The workspace table is `matchboard_accounts`. Never ship privileged keys or real roster data. The local optimizer does not require an external optimization service. Local drafts may contain personal data; avoid shared devices. Production policies, retention and schema are not verified by this document; inspect the backend separately.
