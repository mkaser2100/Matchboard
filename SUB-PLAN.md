# Matchboard · Smart substitution plans

Upload the contents of the ZIP to the existing repository root. Merge the folders and keep the other files. Keep the existing smart planner vendor folder unchanged. No build or database migration is required.

## First game

1. Pick a team, create or open a game and set the opening lineup. Add any missing players under Bench. Each game uses its own available players.
2. Choose **Build sub plan**. Review every suggested primary role and specify up to two secondary roles. A blank role gives no permission. Approve keepers in the GK column. A primary #1 is automatically eligible.
3. For one new experience, pick a role under **★ Development**. That selection requests one shift there this game. It counts toward the combined secondary limit. Goalkeeping uses separate permissions.
4. Choose keeper rotation and minutes strategy. Under **Playing time rules**, confirm the mandatory rest limit and both-halves requirement. Open **Other rotation rules** to adjust preferences. Balanced weighs minutes against continuity. Equal puts more weight on equal minutes. Custom uses individual minute targets, which must sum to the game budget. Exact targets can be missed because of eligibility or shift lengths.
5. Choose **Preview plan**, review warnings, then **Apply plan**. Closing the preview retains profile changes but leaves assignments unchanged. Use **Save** in the main header to sync to your account.

## Adjusting the game

Open **Sub plan & locks**. Tap any shift time to lock the whole shift. Tap a player cell to lock an assignment, including a bench rest, or make a permitted swap. Change locks outside the proposed plan. For midgame edits choose **Generate from shift** to preserve earlier assignments. The planner checks eligibility even in preserved shifts.

Blue marks a secondary role, purple a development shift, green a primary role, gold a keeper, and gray a rest. Red flags cells that violate mandatory rules, including bench streaks, a missed half, eligibility and goalkeeper conflicts. The pitch remains available for manual coaching edits. Review the matrix after making changes.

## Rules and limits

- #2 and #3 are interchangeable, as are #4 and #5. Pairing applies to approved outfield roles. A development request uses its exact number.
- The default combined limit is two secondary and development shifts. The 70% primary goal uses outfield minutes. Keeper minutes count toward total playing time.
- Halves requires a shift boundary at halftime. Each half defaults to one goalkeeper. To split either half, select the starting keeper, a different second goalie and the shift when they switch. Times are elapsed game minutes. Both players need GK approval. Auto can retain one keeper. Flexible allows changes at any shift.
- Consecutive bench rests are prohibited by default. Enable **Allow consecutive rests** for an explicit exception and set the maximum (default two). The maximum is mandatory for generated plans. A rest includes any shift off the field, including after leaving goal, and streaks continue across halftime.
- **Require playing time in both halves** defaults to on. If a shift spans halftime, it counts in both halves for the participating players. The existing Halves keeper mode still requires a shift boundary at halftime.
- **Automatic substitutions per shift** uses the bench size, capped at the number of field spots. In strict one-rest mode, a manual goal below the number on the bench is raised automatically. A 14-player 9v9 game needs five changes each shift. The substitution goal, playing streak, primary percentage, minute targets, continuity and assigned backups are preferences.
- Locks, approved roles, keeper selections, the rest limit, both-halves requirement when enabled, and the secondary limit are mandatory for generated plans. Development requests receive high priority and are limited to one shift at the chosen position, but may be missed to meet mandatory rules. Missed requests and minute targets are reported in the preview.
- A goalie playing one 30-minute half in a game with 7.5-minute shifts needs at least two outfield shifts in the other half when consecutive rests are prohibited. Give that player an approved outfield role. If their target is 30 minutes, the mandatory rotation rules can raise their actual minutes to 45.
- If no legal plan is found, the planner checks common conflicts and may use a diagnostic calculation to identify incompatible player rotations. It never applies that diagnostic lineup. Revisit the named players' roles, keeper choices, locked or preserved shifts, or rest settings. Valid incumbents can be returned at the solver time limit without proof of optimality. The preview independently validates mandatory rules before enabling Apply.
- Playing time preferences are saved per team and game format when Apply profiles or Preview plan is used. Future new games inherit those choices; existing games retain their own settings. Save in the main header to sync. Existing games without these settings start with consecutive rests prohibited and both-halves enabled.
- Profiles are matched by exact player name and game size. Recheck them after renaming a player, changing position numbers or changing formats. Existing games retain their own saved profiles. Duplication clears development requests and locks.
- The browser runs a local WebAssembly solver in a worker. Serve the site over HTTP or HTTPS. No roster data goes to an external optimizer.
