# Follow-ups

Owner decisions and the backlog. Delete an item once it is resolved. This file is public: see "Privacy" in `AGENTS.md`.

## Owner decisions open

None.

## Later, not in the first setup

- [ ] Firebase and Cloud Run projects (owner: accounts and money).
- [ ] Google sign-in, with the household allowlist kept out of the repo.
- [ ] Gemini API keys, in the host's secret store.
- [ ] The deploy workflow.
- [ ] The playtest-kit connection.
- [ ] `.claude/settings.json`: `git add -Af` and `git push -uf` (combined short flags) match no ask or deny rule, and `npm publish` and `pnpm publish` are denied for Bash only. `main` is protected by its ruleset either way.
- [ ] The second look takes its copy from the local `HEAD`, without checking that it is the pull request's commit, and its Gemini API fallback reads the instruction files from the checkout. Flashcards has both gaps: fix them there and here together.
- [ ] The second look on a rail pull request: when a later push changes no rail file, that review may fall back to the Gemini API instead of waiting for agy (`askOnce` in `tools/gemini-audit.mjs`). Check whether flashcards does the same.
- [ ] The `held` label that `AGENTS.md` and the Dependabot workflow rely on doesn't exist in this repository yet.
- [ ] The features in the owner's private spec (`docs/SPEC.md`, see `AGENTS.md`).
