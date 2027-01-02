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

## Before v1 is complete

- [ ] Nothing registers the service worker yet, so the app doesn't open offline and can't receive push messages. What registers it also offers the reload after an update.
- [ ] The app registers its push device again at every start when notifications are allowed, and unregisters it before sign-out. Without the first, one typing mistake in the allowlist ends a member's weekly message for good.
- [ ] Settings screens for phone capture, notifications, the calendar address and the weekly snapshots (list, download, restore). A capture token's label is at most 60 characters, and a member has at most 10 tokens: the form says both.
- [ ] `/quick-log` has no screen yet, though the manifest's shortcut opens it.
- [ ] `README.md` says there is no sign-in and no deployment: point it to `docs/deploy.md` once sign-in is in.
- [ ] `docs/deploy.md`: a step for removing a member that also deletes their rows in `capture_tokens` and `captures`, with a warning never to give a former member's id to someone else.

## After the first deployment

- [ ] Read the real CPU time of the daily run in Cloudflare's dashboard, the calendar, weekly message and snapshot jobs included. If a run is cut off, read only recent ledger events before anything that costs money.
- [ ] See whether the first use of `Intl` for a timezone costs there what it costs here (about 10 ms in a cold isolate). If so, find a cheaper way in `src/shared/periods/dates.ts`.

## App

- [ ] When a save fails, the "Logged" toast stays up next to "That could not be saved." (`src/data/claims.ts`): take the first one down.
- [ ] After redeeming or restoring a voucher, keyboard focus goes to "Add voucher", also when the row stays in the folded list (`src/widgets/vouchers_wallet/`).
- [ ] If a correction moves a purchase to another year, and the first year's counter is then set from a statement while the toast is up, Undo adds the purchase to that counter again (`src/data/claims.ts`).
- [ ] Redeeming an offer and counting its spend is two writes: a repository method that does both in one.
- [ ] `BenefitState.unlock` has no "as of" day, so a locked credit can't say how fresh its spend figure is.
- [ ] Record the day a sign-up bonus was paid (a field on `SignupBonus`), so a waiting period can be exact.
- [ ] Record authorized users apart from the people who get per-person benefits, so a free companion card can count toward 5/24.
- [ ] Forms should stop at the field limits in `docs/firestore-layout.md`, since a refused write only says "permission denied". The link and note inputs of the amount form don't (`src/ledger-ui/log-amount-sheet.tsx`).
- [ ] Optional: who last confirmed a saved dining spot (a field on `DiningSpot`).

## Demo household

- [ ] The example voids' ids don't follow `voidIdOf`, so a demo export needs them renamed on restore: fix the seed (`src/data/demo/seed/ledger.ts`).
- [ ] Early in a quarter only one credit resets soon, so "Resetting soon" on Today shows little: add a few monthly credits with something left.

## Worker

- [ ] `readHousehold` fills in default preferences per whole `calendar` or `push` object: merge one level deeper when a switch is added.
- [ ] `readHouseholds` stops at the first household that can't be read, so the others lose that day's jobs.
- [ ] `requireCaptureToken`: posts that arrive together can each write the day of last use. `AND last_used_on IS NOT ?` in the `UPDATE` ends it.
- [ ] Weekly message: release a refused device and delete a gone one right after its own send, correct the comment on `digestJob`, and check that the push keys are usable before the first device is marked as sent.
- [ ] `sendPush` signs a header for every device; one per push service saves CPU.
- [ ] Before raising the limit of 25 messages a run, count outgoing requests and the 50 database queries a run together.
- [ ] Decide whether a calendar feed that had dates should survive a catalog that lacks the household's cards. Today it becomes empty.
- [ ] `calendar-build` can stop an address made between its reading and its writing; the next run brings it back.
- [ ] Calendar feed: after a product change in the past week, a past reset drops off a few days early when both products use one benefit id with different frequencies. `resy-credit` on Amex Gold and Platinum is such a pair.

## Catalog facts to re-read

- [ ] Citi AAdvantage Platinum Select: new terms are announced from 24 January 2027. Read Citi's own pages after that day.

## Tools and tests

- [ ] `firebase-tools` 16 needs Java 25, on the PC and in CI first. Dependabot will propose it.
- [ ] `pnpm audit` reports high-severity advisories in development tools only (`tar` through `firebase-tools`, `ws` through `wrangler`); `pnpm audit --prod` finds none. Dependabot's own updates for `tar`, `uuid` and `minimatch` failed, so read those runs first, then update or pin patched versions.
- [ ] `tests/worker/harness.ts` uses wrangler's deprecated `unstable_startWorker`: move to `createTestHarness`.
- [ ] Some tests time out when several full runs share one computer, and pass alone. The files in `tests/worker/` that start two Workers use over half of their 60 s even then, since `startTestWorker` runs the migrations in a process of its own each time, one after the other: apply them once and copy the result. Also two in `tests/registry/drop-in.test.ts` (5 s), and "opens from its link, with no request to anywhere" in `tests/auth/sign-in.test.tsx` (twice, the second time with a 4 s wait).
- [ ] `tests/worker/capture.test.ts`, "that is malformed or too large is refused", sometimes gets a 500 "Network connection lost" on a busy computer. Probably the 1 MB body: the Worker refuses it before reading it all. Check that, and what a phone would see.
- [ ] The second look (`tools/gemini-audit.mjs`) can't read an answer whose lines start with a bullet and a label in backticks, and asks for a second reviewer instead.
- [ ] The second look's copy of the diff is cut off by a long lockfile, and GitHub gives no diff at all for a pull request over 300 files.
