# Follow-ups

Owner decisions and the backlog. Delete an item once it is resolved. This file is public: see "Privacy" in `AGENTS.md`.

## Owner decisions open

None.

## Later, not in the first setup

- [ ] Firebase and Cloudflare projects (owner: accounts and money).
- [ ] Google sign-in, with the household allowlist kept out of the repo.
- [ ] Gemini API keys, in the host's secret store.
- [ ] The deploy workflow.
- [ ] The playtest-kit connection.
- [ ] `.claude/settings.json`: `git add -Af` and `git push -uf` (combined short flags) match no ask or deny rule, and `npm publish` and `pnpm publish` are denied for Bash only. `main` is protected by its ruleset either way.
- [ ] The second look takes its copy from the local `HEAD`, without checking that it is the pull request's commit, and its Gemini API fallback reads the instruction files from the checkout. Flashcards has both gaps: fix them there and here together.
- [ ] The second look on a rail pull request: when a later push changes no rail file, that review may fall back to the Gemini API instead of waiting for agy (`askOnce` in `tools/gemini-audit.mjs`). Check whether flashcards does the same.
- [ ] The features in the owner's private spec (`docs/SPEC.md`, see `AGENTS.md`).

## Card catalog schema, to check later

Facts the schema (`tools/catalog/schema.ts`) or the matching can't express yet, so the cards leave them out or put them in a note.

- [ ] A spending cap shared by two rates, or one that covers a whole promotion.
- [ ] Terms that differ by account-opening date.
- [ ] An end date on a loyalty status.
- [ ] An unlock based on something other than a spend total.
- [ ] One authorized-user fee that covers several cards.
- [ ] Rates tiered by other spending (Bilt's rent and mortgage rate).
- [ ] A merchant-limited rate that also requires a category (Costco gas matches only "Costco Gas").
- [ ] A parent category's rate that leaves out a child (the Travel chip shows Autograph Journey's base rate).
- [ ] Choose-your-category groups: the cards offer single categories where the issuer offers groups.
