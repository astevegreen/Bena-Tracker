# Follow-ups

Owner decisions and the backlog. Delete an item once it is resolved. This file is public: see "Privacy" in `AGENTS.md`.

## Owner decisions open

None.

## Later, not in the first setup

- [ ] Firebase and Cloudflare projects (owner: accounts and money).
- [ ] Gemini API keys, in the host's secret store.
- [ ] The deploy workflow.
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
- [ ] Whether additional cardholders get a loyalty status too: a per-person flag on a card's `loyalty` entry, so the Loyalty view can list it for them.

## After the first deployment

- [ ] Read the real CPU time of the daily run in Cloudflare's dashboard, the calendar, weekly message and snapshot jobs included. If a run is cut off, read only recent ledger events before anything that costs money.
- [ ] See whether the first use of `Intl` for a timezone costs there what it costs here (about 10 ms in a cold isolate). If so, find a cheaper way in `src/shared/periods/dates.ts`.
- [ ] The first signed-in request in a new isolate takes about 10 to 15 ms of CPU here, mostly the sign-in check, and the Free plan gives 10: measure it there (`worker/`).

### On real phones

- [ ] Weekly message, on Android and on an iPhone with the app on its Home Screen: it arrives, a tap opens the app or brings it forward, and nothing arrives after signing out. An iPhone in a Safari tab shows the Home Screen instructions.
- [ ] Calendar address: Apple Calendar and Google Calendar subscribe, dates appear after a daily run, and revoking ends it.
- [ ] Calendar buttons: on Android, "Add" beside a date opens Google Calendar with it filled in, and the link sent to a computer subscribes there; on an iPhone, "Add to Apple Calendar" subscribes (`src/settings/sections/calendar/`).
- [ ] `docs/phone-capture.md`: go through the iPhone, Tasker and MacroDroid steps, and send real wallet and bank notifications to see that their wording is read right (`worker/lib/capture-notification.ts`).
- [ ] Turning notifications on cleans up its own subscription without checking that the browser still holds that one (`register` in `src/mounts/push_device/device.ts`): see in a real browser that it can't remove a newer one.
- [ ] Android navigation bar: in the installed app it matches the dark theme's tab bar, with buttons and with gestures, and the splash screen has no light flash (`src/pwa/manifest.ts`). An app installed earlier may need installing again.

### With real Gemini keys

- [ ] Try real phrases and situations, then adjust the 0.3 floor for a likely category or rule, the time limits in the app (2.5, 8 and 25 s) and in the Worker (1.5, 4 and 20 s), and the wording of the questions.
- [ ] Dining ideas: see whether usable links come back, and whether Google's suggestion block fits its frame, which has a fixed height of 80 px (`src/widgets/dining_directory/ideas.tsx`).
- [ ] Dining ideas: compare the searches on Google's bill with the number each answer reports. An answer with suggestions but no count is taken as one search; count it as `SEARCHES_WHEN_UNKNOWN` (`worker/lib/ai-dining.ts`).

## From the playtest of 2 January 2027

The owner said yes to these. The number is the finding's in that run's report. Two can share files, such as 4, 6 and 8 in the Dining tab, so build those together.

- [ ] 1: Coverage Check puts the cover that fits first when somebody types a household item, such as "washing machine broke": Extended warranty knows the common appliances, and on a tie general purchase covers come before car, phone and baggage, unless one of those was typed (`src/widgets/perks_directory/coverage.ts`, `catalog/protections/`).
- [ ] 3: A "Which card?" answer says who carries a card instead of "Not with you", and says so when nobody does (`src/which-card/view/suggestion-row.tsx`, `src/which-card/facts.ts`).
- [ ] 4: With a city typed in Dining that has no saved spot, the list says so, and the rest stand under "Other cities" (`src/widgets/dining_directory/spots.ts`, `spot-list.tsx`).
- [ ] 5: Once something is typed, Coverage Check lists each matching cover once, with every open card's own terms, limit and length under it. All open cards is the default, and people can pick one or more cards to see only those. It keeps to the card's terms and never says that something is covered (`src/widgets/perks_directory/coverage-view.tsx`).
- [ ] 6: The app writes "program" everywhere that people read it, not "programme" (`src/widgets/dining_directory/`, `src/widgets/vouchers_wallet/voucher-form.tsx`).
- [ ] 7: Dates in a "Which card?" answer look as in the rest of the app, such as "Feb 13" and "Dec 29, 2026" (`src/which-card/facts.ts`, `src/which-card/sources/`).
- [ ] 8: The heading over the saved restaurants is "Your spots", as in the texts around it (`src/widgets/dining_directory/spot-list.tsx`).

## App

- [ ] Move the list of cards, with adding and editing one, out of the Perks tab (owner's ask, 2 January 2027): probably to a section of its own in Settings (`src/widgets/eligibility_milestones/cards-section.tsx`, `src/settings/sections/`). Suggested: spend progress, 5/24 and bonus waits stay in Perks, and screens that are empty without a card link to the new place. The spec's description of both places changes with it.
- [ ] Let people delete a card that was only a try-out (owner's ask, 2 January 2027). "Delete card" shows only while nothing is recorded on the card (`hasHistory` in `src/card-editor/lifecycle.ts`), so offers, vouchers and enrollments have to be deleted one by one first, and a card with a logged claim, even an undone one, or with spend on a counter can only be closed, and then still counts toward 5/24. The log can't be deleted from (`firestore.rules`), so decide first what happens to the card's entries. Suggested: keep them, and mark the card as removed so that it, its entries and its spend leave every list, total and count, after a question that says so.
- [ ] After redeeming or restoring a voucher or an offer, keyboard focus goes to "Add voucher" or "Add offer", also when the row stays in the folded list (`src/widgets/vouchers_wallet/`, `src/widgets/targeted_offers/`): keep it on the row.
- [ ] When a save fails, the "Logged" toast stays up next to "That could not be saved." (`src/data/claims.ts`): take the first one down.
- [ ] If a correction moves a purchase to another year, and the first year's counter is then set from a statement while the toast is up, Undo adds the purchase to that counter again (`src/data/claims.ts`).
- [ ] Redeeming an offer and counting its spend is two writes: a repository method that does both in one.
- [ ] `BenefitState.unlock` has no "as of" day, so a locked credit can't say how fresh its spend figure is.
- [ ] Spend progress says "as of" the day of the last statement, also when its total holds purchases logged since (`src/widgets/eligibility_milestones/progress-section.tsx`, `src/which-card/sources/milestones.ts`): say that logged purchases are included.
- [ ] Record the day a sign-up bonus was paid (a field on `SignupBonus`), so a waiting period can be exact.
- [ ] Record authorized users apart from the people who get per-person benefits, so a free companion card can count toward 5/24.
- [ ] Forms should stop at the field limits in `docs/firestore-layout.md`, since a refused write only says "permission denied". The link and note inputs of the amount form don't (`src/ledger-ui/log-amount-sheet.tsx`).
- [ ] Optional: who last confirmed a saved dining spot (a field on `DiningSpot`).
- [ ] The day formatter is copied between the vouchers and offers widgets (`wallet.ts`, `offers.ts`): move it to `src/ui/`.
- [ ] Which Card's scrolling category row shows the browser's heavy native scrollbar on desktop (`ChipRow` in `src/ui/chip.tsx`): use a thinner one, or wrap the row at wide widths.
- [ ] `words` in `src/which-card/terms.ts` stops after 120 characters, so the matcher can miss words of a long name: use one uncapped splitter there and in `src/widgets/perks_directory/words.ts`.
- [ ] Two offline devices can each create an enrollment record for the same thing (`src/widgets/perks_directory/enrollment.ts`): derive the id from person, card, kind and target.
- [ ] Dining tab: the Resy link can't open the chosen city (`src/widgets/dining_directory/programmes.ts`). A table of Resy city addresses, each checked by hand, would allow it.
- [ ] The time zone sheet opens at the top of the list: scroll the selected zone into view (`src/settings/sections/household/time-zone-sheet.tsx`).
- [ ] Restoring a partial file, the warning says spend logged here "will be added" to the counters, also when an undone claim makes it a subtraction (`src/import/plan.ts`): say the counters will change.
- [ ] If the restore sheet is closed during a retry and the file no longer passes, the toast says the household changed (`src/import/restore-review.tsx`): say the file can't be restored.
- [ ] A lazy part whose file fails to load stays failed, since React keeps the rejected import and "Try again" can't recover (`src/card-editor/card-editor.tsx`, `src/app/module.tsx`): offer a page reload for a failed chunk.
- [ ] The tab of a first visit isn't controlled by the service worker until it reloads, so its lazy parts fail offline or after a deployment (`src/pwa/sw/sw.ts`): claim open pages on activation.
- [ ] Nothing shows between tapping Reload on "Update available" and the reload (`src/mounts/app_update/`): if that is noticeable on a phone, show "Updating…".
- [ ] A saved layout is checked only for its number of tabs (`isLayout` in `firestore.rules`), so a tab without a widget list would likely break that member's screen: skip or default it when reading.
- [ ] An entry made offline, not sent before the app closed and refused at the next start, disappears without a message (`src/data/firestore/ledger.ts`): keep a list of unsent entries on the device and compare it with the ledger at the start.
- [ ] With two tabs, one can say "synced" while the other's entries wait, since each counts its own (`src/data/firestore/sync.ts`): share the count.
- [ ] Signing out asks only its own tab about unsent entries, so another tab's can be lost without the question in rare cases (`src/auth/methods/google/session.ts`): ask the other tabs over the channel that ends them.
- [ ] On a very slow connection the start waits for Firebase to look up the signed-in person (`src/auth/methods/google/sign-in.ts`): open from the device's copy first and check the person afterwards.
- [ ] A purchase logged on another device while a restore writes that card can be missing from its totals (`src/data/firestore/backup.ts`): read the card again inside a transaction.
- [ ] Two people's very first sign-ins at the same moment can get the same place in the member order (`src/data/firestore/first-use.ts`): break ties by id where members are sorted.
- [ ] A phone purchase confirmed only as spend, or against an offer, carries no id (`src/mounts/capture_inbox/`). If the app closes before the answer, nobody can tell whether it counted, and another device can count it again: give `addSpend` an optional `eventId` that writes a create-only marker in the same batch (both adapters, `firestore.rules`, the contract tests and the backup).
- [ ] With two tabs, one can take a phone purchase out of the inbox early, or offer to confirm one that the other is still writing (`src/mounts/capture_inbox/logged.ts`): let the data layer say whether one ledger entry is saved.
- [ ] Undo on logged spend, tapped before the server refuses that spend, can subtract an amount that was never added (`src/which-card/use-logging.ts`, `src/mounts/capture_inbox/logging.ts`).
- [ ] Undoing a confirmed phone purchase doesn't bring it back to the inbox (`src/mounts/capture_inbox/`).
- [ ] The phone inbox has its own copy of the Which Card logging, because that one is fixed to today: let `src/which-card/use-logging.ts` take a day and an event id, and use it in both.
- [ ] The guide link in the phone capture settings points at this repository, so a fork shows these docs and not its own (`src/settings/sections/capture/`).
- [ ] A notification switch that fails after its session has ended still saves "off". If the same member signs out and back in within 20 s, they can lose the weekly message (`turnOn` in `src/mounts/push_device/device.ts`).
- [ ] Notification subscriptions, rare sequences over several tabs: after access is withdrawn, a tab that wakes very late can remove the same member's new one until the next start; and when Google ends a sign-in, one can stay until the next start (`src/mounts/push_device/device.ts`, `src/auth/methods/google/`).
- [ ] Around a cancelled sign-out, two rare timings of the notification switch end without a word, and one of them without saving the household's preference (`src/settings/sections/notifications/`).
- [ ] The calendar settings hide their status line while it is empty, so some screen readers may miss the first message (`src/settings/sections/calendar/address.tsx`): keep it in place, as the AI screens do.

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
- [ ] OpenTable's `?metroId=` numbers (`src/widgets/dining_directory/opentable-metros.ts`) are not a documented address: check the table now and then.

## Tools and tests

- [ ] `firebase-tools` 16 needs Java 25, on the PC and in CI first. Dependabot will propose it.
- [ ] `pnpm audit` reports advisories in development tools only (`tar`, `glob`, `uuid` and OpenTelemetry through `firebase-tools`, `ws` through `wrangler`, `minimatch` through `workbox-build`); `pnpm audit --prod` finds none. Dependabot's own updates for `tar`, `uuid` and `minimatch` failed, so read those runs first, then update or pin patched versions.
- [ ] `tests/worker/harness.ts` uses wrangler's deprecated `unstable_startWorker`: move to `createTestHarness`.
- [ ] "opens from its link, with no request to anywhere" in `tests/auth/sign-in.test.tsx` timed out twice on a busy computer (5 s, the second time with a 4 s wait). Five full runs at once no longer bring it up, so its cause is unknown.
- [ ] A computer with far more to do than it has cores for still fails app tests at random: Vitest gives up starting workers, and the first load in `tests/registry/drop-in.test.ts` can pass its 60 s. Seen once, with five full runs at once and other work besides.
- [ ] `worker/routes/push.ts` reads a whole body before it looks at its length (`readBody`): stop at the limit, as `readText` in `worker/lib/ai-input.ts` does.
- [ ] The second look (`tools/gemini-audit.mjs`) can't read an answer whose lines start with a bullet and a label in backticks, and asks for a second reviewer instead.
- [ ] The second look's copy of the diff is cut off by a long lockfile, and GitHub gives no diff at all for a pull request over 300 files.
- [ ] `tests/card-editor/`, and once `tests/rules/with-emulator.test.ts`, run into their time limits when the computer is busy: find what is slow in them, and give those cases a longer limit if it can't be faster.
- [ ] `pnpm test:rules` under heavy load: the emulator's Java once stopped with "failed to create a child event loop", cause unknown. And in one CI run a port of the emulator refused the first test file: the launcher now waits for the emulator and its hub, but that this was the cause isn't proven. If the first returns, start from the emulator's log, which the launcher prints when a run stops early; for the second, find out which port it was.
- [ ] Missing tests: an emulator test for a phone purchase refused after a restart (`tests/rules/`); Undo while its write waits (`tests/mounts/capture_inbox/`); that a cancelled sign-out puts the shared sign-out mark back, and that a switch failing after a sign-out shows no error (`tests/mounts/push_device/`).
