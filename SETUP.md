# Setup and deployment

## Existing deployment
GitHub Pages serves https://mkaser2100.github.io/Matchboard/. Merge changed files into the repository root, preserving `js/`, `css/` and `vendor/`. Commit related changes together. Check Pages deployment status and reload the deployed application. Preserve relative paths and update module/worker cache versions when runtime changes require it. Documentation-only changes require no cache bump or SQL migration.

## Local development
Run `python3 -m http.server 8000` and open http://localhost:8000/. Do not open index.html directly from disk. Use a separate Supabase project for integration tests; the checked-in configuration may point to production. Retain vendor licenses and compatible JS/WASM pairs.

## Backend requirements
The existing app uses Supabase Auth and `matchboard_accounts`, with an owner-restricted workspace containing teams, a unique user ID and revision metadata. Inspect `js/supabase.js` for the exact query contract before changing schema. This repository does not provide a verified fresh-install migration; obtain the deployed schema, constraints, grants and policies from the project administrator before provisioning another environment.

- Enable the email/password flow used by the app; configure email confirmation and password recovery as appropriate.
- Add the exact application URL (including trailing slash for Pages) to Auth redirect URLs. Do not overwrite unrelated shared project settings.
- Use only a browser-safe publishable/anon key. Never embed service-role credentials.
- Enable RLS and verify that authenticated owners can access only their own workspace; verify anonymous and cross-account access is denied. Test revision conflicts and unique IDs.
- Verify email delivery and redirect behavior in the deployed environment.

## Accounts and saving
Guests can work locally; browser storage is not a backup. Sign in/register to sync, using the unique ID and email/password flow. Complete email confirmation if required. Remember me opts into persistent authentication; otherwise session storage is used. Sign out on shared devices and avoid concurrent edits across devices. Local draft data can persist independently of session lifetime; use a trusted device.

Changes checkpoint locally and cloud saves are queued when signed in and online. Wait for successful synchronization. Offline or conflict status means cloud persistence is not confirmed. Preserve local edits before troubleshooting; do not clear browser storage blindly.

## Troubleshooting
Blank page: inspect console/network for missing modules, stale cache or worker assets. Auth errors: check redirect URL and provider settings. Sync errors: check network, account, RLS and revision conflicts. Optimizer errors: check worker/WASM delivery and input feasibility. See [Testing](TESTING.md).
