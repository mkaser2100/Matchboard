# Engineering instructions for Matchboard

- Read README, ARCHITECTURE, SUB-PLAN and TESTING before modifying relevant behavior. Inspect actual code; documentation is not a substitute for implementation.
- Keep changes scoped. Preserve unrelated features, saved games, historical minutes and backward compatibility. Avoid unnecessary module rewrites or vendor changes.
- Keep the interface intuitive for an untrained coach. Use existing navy/mint design tokens, support light/dark and responsive layouts, and avoid redundant controls. Preserve keyboard/focus accessibility.
- Separate playing-time strategy from rotation style. Never silently relax mandatory rules or apply invalid diagnostic plans. Keep preview and accepted assignments consistent. Validate solver output independently.
- Preserve account isolation, revision checks, local draft recovery and serialized autosave. Never expose privileged keys or real youth data. Use fictional test fixtures and an isolated backend.
- Update relevant module/worker cache references when runtime changes require it. Preserve relative paths for GitHub Pages and compatible WASM assets.
- Run relevant checks from TESTING.md; report actual results, limitations and untested integration paths. Do not invent test evidence.
- Update affected documentation and changelog in the same change. Avoid inventing release tags or dates.
- For handoff, provide only added/modified files in a ZIP preserving repository-relative paths unless requested otherwise. Do not push to the repository without explicit authorization. Identify any files that must be manually removed or archived.
