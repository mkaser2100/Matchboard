# Matchboard account edition

Extract this archive and upload index.html and the css, js and vendor folders together to the root of mkaser2100/Matchboard, replacing earlier versions. No npm install or SQL is required.

In Supabase Authentication → URL Configuration → Redirect URLs, add https://mkaser2100.github.io/Matchboard/ if missing. Include the trailing slash. Keep existing URLs and the shared Site URL unchanged. For a different host, add its exact application URL instead. Open the site at that exact address.

## First save
Build a draft and click Save. Choose a unique ID and register with email and password, or sign in with an existing account on this Supabase project. An ID is claimed when a verified user finishes signing in. Keep the draft tab open during email verification. Return to that tab and sign in to complete the save. Wait for the saved indicator before closing. Future changes require clicking Save.

## Returning users
Select Load saved teams. Sign in with email and password. The public ID alone cannot open a roster. Use Forgot password to request a reset link. Remember me persists the session across browser restarts. On shared devices leave it unchecked and explicitly sign out.

The app uses the project's existing Supabase Auth users and an owner-restricted matchboard_accounts table. Guest drafts stay in memory until saved. No password is stored in Matchboard tables. The old guest endpoint was disabled when empty. The bundled Supabase browser client and its license are in vendor.
