# Coach's guide

## Teams and roster
Select a team from the workspace header. In Roster, add a player or open an existing player to edit details. Use distinct names (e.g. first name and last initial). Set positions appropriate to the game format: primary is the preferred role, secondary roles are approved alternatives, and development is a targeted learning opportunity. Approve goalkeeper eligibility separately. Set playing-time preferences (more, standard or less) where available. Existing games may retain their own profile snapshots; review them before planning. Remove players carefully and use Undo if offered.

## Games and lineups
Open New game. Enter the date and optionally the start time and opponent. The match settings show format, halves, total minutes and shifts per half together, with the calculated shift duration. The app remembers the last successfully created setup for each team and format; older games can supply defaults. For a format without a previous setup, choose the settings yourself. Availability starts with everyone available for the full match. Open Edit availability to mark absent, late or early-departing players; Done returns to the game details and Cancel discards availability edits. Choose Smart lineup, Previous lineup or Start from scratch; the previous-game selector appears only when Previous is selected, and options require compatible profiles or games as appropriate. Create game opens the lineup. Tap or drag players to adjust positions and backups. A backup does not earn minutes unless actually assigned to the field. Customize player appearance and theme as desired.

## Build rotation plan
1. Choose Equal (similar playing time), Balanced (roster preferences and tactical balance), or Custom (individual minute targets).
2. Review positions and targets. Custom targets must total the available player-minute budget; use suggested allocations and adjust in shift-sized increments. Targets are not guarantees.
3. Choose goalkeeper rotation: full game, halves, or flexible. In halves mode choose an eligible keeper for each half, optionally a second keeper and handoff shift. Goalkeeper minutes count toward total time.
4. Choose substitution preferences: everyone plays in both halves, avoid back-to-back bench shifts, and keep the starting lineup. Availability and locked assignments can limit feasibility.
5. Choose rotation style independently of minutes: Competitive favors primary positions, Balanced mixes strengths and development, Development encourages more approved positional variety.
6. Generate a plan, review minutes and warnings, then accept it. A preview is not an applied lineup. Review the shift matrix and edit or lock assignments as needed.

Example: 14 available players, 9 field spots, 60 minutes and 8 shifts gives 540 player-minutes, 7.5 minutes per shift and an average of 38.57 minutes per player. Exact equality is impossible with whole shifts; constraints may increase differences.

## Game day and history
Use the applied plan at kickoff. Confirm actual substitutions as they happen; adjust the lineup for unexpected changes. In two-half games the clock pauses at halftime. Start the second half explicitly. Replanning preserves started/confirmed shifts and uses actual logged time where available. End the game to record actual minutes. Review Playing time and manage history to correct records when needed. Planned and actual minutes are distinct; visual reminders are not guaranteed background notifications.

## Saving and Undo
Edits save locally and synchronize automatically for signed-in users when possible. Check the header status. A removal notification may offer Undo for about ten seconds; hovering or focusing pauses dismissal. Undo is not a permanent recycle bin. On shared devices sign out; do not rely on browser drafts as backups.

## When no plan is found
Review the named players' approved positions, availability, keeper choices and locks. Consider relaxing bench rules only if appropriate. A failed diagnostic is not applied. Do not assume failure proves mathematical infeasibility: search time is bounded. See [planner rules](SUB-PLAN.md).
