# Matchboard

[Open Matchboard](https://mkaser2100.github.io/Matchboard/) · [Coach guide](USER-GUIDE.md) · [Setup](SETUP.md)

Matchboard helps soccer coaches build lineups, plan substitutions, distribute playing time and review player development. It supports 5v5, 7v7, 9v9 and 11v11, multiple teams, configurable formations, player availability, goalkeeper rotations and light/dark themes.

## Quick start
1. Create or select a team and add players in Roster.
2. Assign primary, secondary and development positions and playing-time preferences.
3. Open New game, review the remembered match settings, optionally edit availability, and choose Smart, Previous or Scratch for the starting lineup.
4. Set the opening lineup and open Build rotation plan. Choose playing time, goalkeeper assignments, substitution preferences and rotation style.
5. Generate, review and accept the plan. Check planned minutes and use Game day to track actual participation.
6. Sign in to synchronize your workspace; check the save status before leaving.

## Documentation
- [User guide](USER-GUIDE.md): coaching workflows.
- [Rotation planner](SUB-PLAN.md): constraints and optimization.
- [Setup](SETUP.md): deployment and account configuration.
- [Architecture](ARCHITECTURE.md): modules and data flow.
- [Testing](TESTING.md): release checklist.
- [Changelog](CHANGELOG.md): historical changes.
- [Engineering instructions](AGENTS.md): contributor expectations.

## Technology
Static HTML/CSS and native JavaScript modules, GitHub Pages, Supabase Auth and PostgreSQL, and a browser worker running HiGHS WebAssembly. No npm build is required. Run `python3 -m http.server 8000` from the root for local development. Use fictional data and a separate backend for write tests.

Do not commit real youth rosters, passwords or privileged database credentials. See the setup guide for security requirements.
