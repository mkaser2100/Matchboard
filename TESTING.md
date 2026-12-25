# Testing and release checklist

This is a proposed regression standard, not a record of completed tests. Use fictional players and a separate test backend. Record commit, environment, browser, expected/actual results and failures for each release.

| Area | Required scenarios and expected result |
|---|---|
| Startup | Serve over HTTP; no console/import errors; worker and WASM load; deployed Pages paths work |
| Roster | Add/edit/remove, duplicate names, role changes, preferences, Undo; historical games remain intact |
| Games | All formats; one/two halves; 40 min/8 shifts and 60 min/8 shifts; date/time ordering; remembered settings by team/format and reload; all three lineup sources; separate availability editor Done/Cancel and insufficient players; edit/duplicate; delete/undo/reload |
| Minutes | Equal, Balanced standard/more/less, Custom valid/invalid budgets; total field minutes conserved; target variance accurate |
| Rotation | Competitive/Balanced/Development; competitive cap flexibility; approved roles only; locks and opening lineup respected |
| Keepers | Full game, halves, split halves, flexible, ineligible keeper and incompatible locks; all 12 built-in formations; direct halftime outfield/keeper swaps, mid-half kit rests, single-period midpoint and floating-point boundaries; total keeper minutes correct |
| Constraints | No consecutive rests, both halves, late/absent players, impossible inputs; invalid diagnostic never applied |
| Preview | Cancel does not apply assignments; accept matches reviewed shifts; manual edits and locks persist |
| Live | Kickoff, halftime, restart, late substitutions, replan, end game; actual minutes distinct from planned |
| Persistence | Guest reload, sign-in, autosave, offline/reconnect, rapid edits, two-device conflict, failed local storage |
| Security | Two test accounts cannot read/write each other's data; anonymous access denied; no privileged keys |
| UI | Phone/tablet/desktop, light/dark, keyboard navigation, focus, toast dismissal and Undo; New game fits tablet landscape with normal/previous lineup; footer remains visible on smaller screens; availability editor scrolls independently |
| Legacy | Older games without new fields load; saved plans and actual history preserved |

## Suggested local checks
Run `python3 -m http.server 8000` from root. For native module syntax, use `node --input-type=module --check < js/optimizer.js` and repeat for changed modules. Inspect browser console and network. Use the real worker in browser tests; mocked backend tests do not establish production RLS correctness.

Run the automated keeper handoff regression with Node 22 or newer: `node tests/keeper-handoff.mjs`. It uses the bundled HiGHS solver and fictional rosters.

## Numerical fixtures
60-minute 9v9 with 14 available: 540 player-minutes, eight 7.5-minute shifts, five bench players. 40-minute 5v5 with eight available: 200 player-minutes, eight five-minute shifts, average 25 minutes. Check each shift has distinct eligible players and sum of planned minutes equals field capacity times duration. Test a deliberately impossible keeper/lock combination and ensure the app reports failure rather than applying an invalid plan.

## Release gate
Document tests actually run, failures and untested areas. Review changed files and cache references; verify documentation links and no sensitive data. Deploy, smoke test with a fictional workspace, and retain a known-good commit for rollback. Do not claim live integration tests passed without running them.
