# Matchboard · Smart substitution plans

Upload the contents of the ZIP to the existing repository root. Merge the folders and keep the other files. Keep the existing smart planner vendor folder unchanged. No build or database migration is required.

## First game

1. Pick a team, create or open a game and set the opening lineup. Add any missing players under Bench. Each game uses its own available players.
2. Choose **Build sub plan**. Review every suggested primary role and specify up to two secondary roles. A blank role gives no permission. Approve keepers in the GK column. A primary #1 is automatically eligible.
3. For one new experience, pick a role under **★ Development**. That selection approves exactly one shift there this game. It counts toward the combined secondary limit. Goalkeeping uses separate permissions.
4. Choose keeper rotation and minutes strategy. Open **Rotation rules** to adjust preferences. Balanced weighs minutes against continuity. Equal puts more weight on equal minutes. Custom uses individual minute targets, which must sum to the game budget. Exact targets can be missed because of eligibility or shift lengths.
5. Choose **Preview plan**, review warnings, then **Apply plan**. Closing the preview retains profile changes but leaves assignments unchanged. Use **Save** in the main header to sync to your account.

## Adjusting the game

Open **Sub plan & locks**. Tap any shift time to lock the whole shift. Tap a player cell to lock an assignment, including a bench rest, or make a permitted swap. Change locks outside the proposed plan. For midgame edits choose **Generate from shift** to preserve earlier assignments. The planner checks eligibility even in preserved shifts.

Blue marks a secondary role, purple a development shift, green a primary role, gold a keeper, and gray a rest. Red flags an unapproved manual assignment. The pitch remains available for manual coaching edits. Review the matrix after making changes.

## Rules and limits

- #2 and #3 are interchangeable, as are #4 and #5. Pairing applies to approved outfield roles. A development request uses its exact number.
- The default combined limit is two secondary and development shifts. The 70% primary goal uses outfield minutes. Keeper minutes count toward total playing time.
- Halves requires a shift boundary at halftime. Each half defaults to one goalkeeper. To split either half, select the starting keeper, a different second goalie and the shift when they switch. Times are elapsed game minutes. Both players need GK approval. Auto can retain one keeper. Flexible allows changes at any shift.
- Bench and playing streaks, substitution count, primary percentage, target minutes, continuity and backup assignments are preferences. A 14-player 9v9 team needs five changes to bring everyone off the bench at once.
- Locks, eligible roles, keeper selections, development shifts and the secondary limit are mandatory for generated plans. If no legal plan is found, check the messages and adjust coverage. A time limit can end the search before the best solution is proven.
- Profiles are matched by exact player name and game size. Recheck them after renaming a player, changing position numbers or changing formats. Existing games retain their own saved profiles. Duplication clears development requests and locks.
- The browser runs a local WebAssembly solver in a worker. Serve the site over HTTP or HTTPS. No roster data goes to an external optimizer.
