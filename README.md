# Matchboard

[Open Matchboard](https://mkaser2100.github.io/Matchboard/) · [Deployment guide](SETUP.md)

Build a soccer lineup, plan substitutions and see how many minutes each player will get. Start with **Try sample team** to explore a 9v9 game without creating an account.

## Plan a game

1. Select **New team** and enter one unique player name per line. Use a nickname or last initial to distinguish players who share a first name.
2. Choose **Plan first game** or **+ Game**. Set the date, optional opponent, format, game length and shift length. Exclude halftime and uncheck unavailable players.
3. Choose a formation or drag players into position. Tap a player to swap starters or assign backups. A substitute can cover several positions.
4. Select **Balance shifts** to generate rotations from your opening lineup. This replaces later shifts and can rotate the goalkeeper. Check each shift and adjust assignments before kickoff.
5. Review **Planned minutes** and the **Sub plan**. Use **Print** for a sideline copy.

### How minutes work

Only players on the field earn minutes. A backup listed in several positions earns no extra time. If the game ends partway through a shift, Matchboard counts only the remaining minutes.

| Format | Available players | Game | Shift | Playing time |
| --- | ---: | ---: | ---: | --- |
| 5v5 | 8 | 40 min | 5 min | 25 minutes each with balanced shifts |
| 9v9 | 13 | 60 min | 7.5 min | 540 total player-minutes across 8 shifts |

The planner supports **5v5, 7v7, 9v9 and 11v11**. Use **Team look** to switch between jerseys, circles and cards or customize shirt colors and patterns. Light and dark modes are available.

## Save and return

- Guest drafts stay in the current tab. **Save** stores all teams and games. Wait for **✓ Saved** before closing the tab. Save again after making changes.
- On first save, choose a unique user ID, email and password, or sign in to an existing account. IDs are case-insensitive and accept 3–24 letters, numbers or underscores.
- If email confirmation is required, keep the draft tab open. Confirm your email, then return to that tab and sign in to finish saving.
- On another device, choose **Load saved teams** and sign in with your email and password. Use **Forgot password?** for recovery.
- On shared devices, leave **Remember me** unchecked and sign out when finished. Avoid editing the same lineup on multiple devices at once.

## Development

Matchboard uses HTML, CSS and native JavaScript modules. Serve the repository root over HTTP. No build or npm install is required.

```sh
python3 -m http.server 8000
```

Open [localhost:8000](http://localhost:8000/). The checked-in configuration connects to the deployed Supabase project. Use fictional guest data for local testing. Configure a separate test project before testing database writes.

| Path | Responsibility |
| --- | --- |
| `index.html`, `css/styles.css` | Page structure, responsive layout and themes |
| `js/app.js`, `js/shared.js` | Navigation, rendering, state and dialogs |
| `js/teams.js`, `js/games.js` | Rosters, availability and game plans |
| `js/lineup.js`, `js/jerseys.js` | Formation editing and player appearance |
| `js/substitutions.js` | Rotations, changes and planned minutes |
| `js/supabase.js` | Accounts, sessions and cloud saves |
| `vendor/` | Bundled Supabase browser client and license |

## Hosting and privacy

GitHub Pages serves the static site at [mkaser2100.github.io/Matchboard/](https://mkaser2100.github.io/Matchboard/). Keep relative asset paths intact and include the exact deployed URL, with its trailing slash, in Supabase Auth redirect URLs.

Supabase Auth manages passwords. The `matchboard_accounts` table stores one workspace per owner, including a unique user ID, teams and a revision number. Row-level security restricts access by account. Revision checks help prevent older edits from overwriting newer saves.

Keep real rosters, credentials and privileged database keys out of this public repository. Only a publishable key belongs in the browser client.
