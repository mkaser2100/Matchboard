# Changelog

Historical feature summary reconstructed from repository documentation and recent development. Exact release dates/tags are not established; entries are grouped by feature rather than invented version numbers.

## Current development baseline
- Simplified roster editing and player position/playing-time preferences; removed paste-list control.
- Rotation builder redesigned around playing time, goalkeeper choices, substitution preferences and rotation style; removed redundant advanced controls and edit/generate-from-shift shortcuts from the builder.
- Equal, Balanced and Custom playing time; weighted roster preferences, suggested allocations and minute variance review.
- Competitive, Balanced and Development presets; competitive secondary cap flexibility to preserve mandatory participation.
- Automatic substitution targets and clearer conflict diagnostics.
- Local checkpoints and queued cloud autosave; temporary floating Undo notification with ten-second timeout and pause on hover/focus.
- Documentation consolidation (this package; not yet deployed).

## Earlier development
- Multiple teams, configurable 5v5/7v7/9v9/11v11 formations, player appearance and themes.
- Game timestamps, game date/time ordering, duplication and deletion; legacy timestamp handling.
- Smart lineup, approved positions, goalkeeper handoffs, locks, development requests and local HiGHS optimization.
- Playing-time dashboard, target/plan variance, live game clock, actual substitution logging and history correction.
- Supabase email/password accounts, unique user IDs and revision-aware workspace persistence.

## Going forward
Use dated release entries tied to actual Git tags. Adopt semantic versioning when a baseline release is explicitly chosen: major for incompatible changes, minor for backward-compatible features, patch for fixes. Record migrations, compatibility notes and validation evidence. Do not assign retrospective versions without evidence.
