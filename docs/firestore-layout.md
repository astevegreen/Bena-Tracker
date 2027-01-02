# What is stored where in Firestore

The contract between `firestore.rules`, the app's Firestore adapter (`src/data/`) and the Worker's reader (`worker/lib/household.ts`). The types are in `src/shared/domain/`; `tests/rules/samples.ts` has one full example of every document, and a new field in a type fails the type check there until the sample and the rules know it.

All people and addresses here are made up.

## Conventions

- **The id is the document's name and never a field.** Add `id` (for an event `eventId`) on reading, and take it off on writing.
- **An absent field is absent, never `null`.** Clear one with `deleteField()`. Leave out `undefined` too: the SDK refuses it.
- **Days and moments are text**, as in the domain types: `2030-03-02` and `2030-03-02T18:00:00.000Z`, exactly what `toISOString()` gives. Never a Firestore timestamp.
- **Money is whole cents**, an integer.
- **No field that isn't listed here.** The rules refuse a document with an unknown one.

## Paths

| Path                                              | Holds                                         | Read                      | Create, update           | Delete       |
| ------------------------------------------------- | --------------------------------------------- | ------------------------- | ------------------------ | ------------ |
| `allowlist/{address}`                             | `{ householdId, memberId }`                   | its own address, get only | nobody                   | nobody       |
| `households/{householdId}`                        | `HouseholdSettings`                           | household, get only       | household                | nobody       |
| `households/{householdId}/ledger/{eventId}`       | `LedgerEvent`                                 | household                 | create only, as yourself | nobody       |
| `households/{householdId}/members/{id}`           | `Member`                                      | household                 | household                | household    |
| `households/{householdId}/cards/{id}`             | `CardInstance`                                | household                 | household                | household    |
| `households/{householdId}/vouchers/{id}`          | `Voucher`                                     | household                 | household                | household    |
| `households/{householdId}/offers/{id}`            | `TargetedOffer`                               | household                 | household                | household    |
| `households/{householdId}/diningSpots/{id}`       | `DiningSpot`                                  | household                 | household                | household    |
| `households/{householdId}/enrollments/{id}`       | `Enrollment`                                  | household                 | household                | household    |
| `households/{householdId}/aliases/all`            | every `LearnedAlias`, in one document (below) | household, get only       | household                | nobody       |
| `households/{householdId}/preferences/{memberId}` | `MemberPreferences`                           | household                 | that member              | nobody       |
| `users/{uid}/diningHistory/{id}`                  | `PersonalDiningSearch`                        | that account              | that account             | that account |

"Household" is anyone whose verified address has an allowlist entry with this `householdId`. "That account" needs an entry too. Everything else is closed, also to members.

The Worker reads with a service account, which the rules don't bind, and never writes here. What the Worker keeps for itself (calendar feeds, push subscriptions, snapshots) is not in Firestore.

## The allowlist entry, made by hand

Nobody can sign in until the owner adds one document per person in the Firebase console, under Firestore Database:

1. Start a collection named `allowlist`, or open it.
2. Add a document. **Document ID:** the person's sign-in address, **all in lower case**, such as `avery@example.com`.
3. Add two fields of type string: `householdId`, such as `household-1`, and `memberId`, such as `avery`.

Everyone in one household gets the same `householdId` and a `memberId` of their own. Both may have letters, digits, `-` and `_`, up to 100. An entry with a capital in its address, a missing field or a misspelt field name opens nothing. Deleting the entry closes the data to that person at their next request.

`memberId` is what the ledger names as the author, so it should be the `id` of that person's `members` document and not change later.

## Documents with something to know

### Settings

The household document itself. `name`, `timezone` and `feeWaived` are required, so that no two devices work out periods in different zones; `homeArea` is optional. It can't be there before the first member signs in, so the adapter creates it complete when `getDoc` finds none, in a transaction, so that two first devices don't overwrite each other. After that, `patch` is an `updateDoc`.

### Ledger

- A claim's id has letters, digits, `-` and `_`, up to 100, and **never starts with `void-`**. `newId()` fits.
- A void's id is exactly `voidIdOf(claim)`, and `voidsEventId` names the claim.
- A void copies `cardInstanceId`, `benefitId`, `memberId` (absent when the claim has none), `periodKey` and `claimedOn` from its claim. The rules compare them with the stored claim, which must be there or come in the same batch.
- `updatedBy` is the caller's `memberId` from the allowlist, always.
- `originalUpdatedBy` is there only when someone else logged the event first, so it is never equal to `updatedBy`. It is a label and not proof: whoever restores a backup states it.
- `updatedAt` is checked for its form only, since a restored event keeps its old one.

### Cards

Period-keyed maps (`spendByPeriod`, `activatedQuarters`, `rotatingCategories`) take period keys only. A counter is `{ cents }` or `{ cents, asOf, setAt }`: `asOf` and `setAt` come together. `cents` may be negative. The rules check this for the sign-up bonus only: they have no loops, so in `spendByPeriod` they check the keys and not the counters, and in `previousTemplates`, `rotatingCategories`, `capReached` and `chosenCategories` not what is inside either. The adapter must write these right, and a reader takes a counter whose `cents` is no integer as absent, and ignores an `asOf` or `setAt` that comes alone. `signupBonus` is complete or absent, which is what stops an increment from building half a bonus on a card that has none.

### Aliases

One document, so that opening the app costs one read instead of one per phrase, and the rules can hold the limit:

```json
{
  "ai": { "taco stand": { "categoryIds": ["dining"], "lastUsedOn": "2030-03-10" } },
  "member": { "corner shop": { "categoryIds": ["groceries"], "lastUsedOn": "2030-03-01" } }
}
```

- The map is the alias's `source` and the key is its `id`. Two maps, because an answer from the model that arrives late can then never replace a member's correction. When a phrase is in both, `member` wins.
- The two together hold at most `MAX_ALIASES`. The rules refuse one more.
- The rules can't look inside each entry, so a reader skips one that has no `categoryIds` list or no `lastUsedOn`.

### Preferences

Every field may be absent in storage, also `calendar` and `push`, which the type requires: absent means the default from `src/shared/domain/`, and **every reader fills it in**, the Worker too. When `calendar` or `push` is there, it is complete.

### Dining searches

By account (`uid`) and not by member id, so that giving a member id to another address doesn't hand over what was searched. A backup leaves them out.

## How to write each operation

Build paths with `new FieldPath(...)`: rate ids and phrases can have dots, slashes or spaces.

| Operation                     | Write                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `put`                         | `setDoc(ref, item without its id)`                                                                                                                                                                                                                                                                                                        |
| `patch`                       | `updateDoc(ref, changes)`, `null` as `deleteField()`. When there is no item it is refused, as it should be (see below)                                                                                                                                                                                                                    |
| `remove`                      | `deleteDoc(ref)`                                                                                                                                                                                                                                                                                                                          |
| `settings.patch`              | `updateDoc(ref, changes)`                                                                                                                                                                                                                                                                                                                 |
| `preferences.patch`           | `setDoc(ref, changes, { mergeFields: [the changed keys] })`. It also creates the document                                                                                                                                                                                                                                                 |
| `cards.patchSignupBonus`      | `updateDoc` on `signupBonus.<key>` for each key. Refused when the card has no bonus                                                                                                                                                                                                                                                       |
| `cards.setChosenCategories`   | `updateDoc` on `chosenCategories.<rateId>`; `null` as `deleteField()`                                                                                                                                                                                                                                                                     |
| `cards.setQuarterActivated`   | `updateDoc` on `activatedQuarters.<quarter>`                                                                                                                                                                                                                                                                                              |
| `cards.setCapReached`         | `updateDoc` on `capReached.<rateId>.<periodKey>`                                                                                                                                                                                                                                                                                          |
| `cards.setRotatingCategories` | `updateDoc` on `rotatingCategories.<quarter>`; `null` as `deleteField()`                                                                                                                                                                                                                                                                  |
| `cards.calibrateSpend`        | `updateDoc` on `spendByPeriod.<key>` or `signupBonus.spend`, with the whole `{ cents, asOf, setAt }`                                                                                                                                                                                                                                      |
| `cards.addSpend`              | `updateDoc` on `spendByPeriod.<key>.cents` and `signupBonus.spend.cents`, each with `increment(cents)`                                                                                                                                                                                                                                    |
| `ledger.append`               | one `writeBatch`: `set` the event, and `update` the card with the increments of `draft.spend`                                                                                                                                                                                                                                             |
| `ledger.void`                 | one batch: `set` the void, and `update` the card with an increment of minus `spend.cents` for each of `spendToReverse`                                                                                                                                                                                                                    |
| `ledger.replace`              | one batch: the void, the new claim with `correctedSpend`, and one `update` of the card with the sum for each counter                                                                                                                                                                                                                      |
| `aliases.save`                | `setDoc(ref, { [source]: { [id]: { categoryIds, lastUsedOn } } }, { merge: true })`, with `deleteField()` in the same write for each evicted phrase and, for every `ai` entry whose phrase is in `member` too. Those count twice in the rules and once in `aliasesToEvict`, so leaving them would end in a full cache that evicts nothing |
| `aliases.touch`               | the same write with the whole entry and the new day. With the day alone, a phrase evicted meanwhile would come back as half an entry                                                                                                                                                                                                      |
| `aliases.remove`              | the same write with `deleteField()` in both maps                                                                                                                                                                                                                                                                                          |
| `diningSearches`              | `put`, `patch` and `remove` as above, under `users/<uid>/diningHistory`                                                                                                                                                                                                                                                                   |

In one batch, write each card once: join the increments of one counter into one, and leave out a sum of zero. `increment(-0)`, which is what undoing a purchase of 0 cents gives, makes the counter a fraction type, and the rules refuse it.

### When a write is refused

**Almost every refusal has the code `permission-denied`.** An update of a document that isn't there has it too, and not `not-found`, since the rules come first and see only the changed fields. So the adapter reads to find out what happened, and treats a `not-found` the same way.

An existing event can't be written again: that is what keeps a retry from counting twice, as the counters in its batch are refused with it. After a refused `append`, `void` or `replace`, read the events of the batch and then the card, from the server:

1. **The new event is there** (for `replace`, the new claim): an earlier try arrived. The promise resolves.
2. **For `replace`, only the void is there:** somebody else undid the claim first. It rejects.
3. **The card is gone:** a void goes again without the card. A claim with `spend` rejects.
4. **The card has no sign-up bonus any more:** try again without that counter.
5. **Anything else** rejects.

The others:

- **`patch`, or a change of one card:** it rejects, whether the item is gone or the value is wrong.
- **`aliases.save` at the limit:** another device filled the cache. Read the document from the server, work out what to evict again and retry once.
- **A listener gets `permission-denied`:** the person's entry is gone or changed. End the session (`onEnd`), and drop what the device has cached.

## Queries and indexes

**No composite index is needed, so there is no `firestore.indexes.json`.** Firestore makes an index for each single field by itself, and these are enough:

| Question                   | Query on `ledger`                                                        |
| -------------------------- | ------------------------------------------------------------------------ |
| `since(from)`              | `where('claimedOn', '>=', from)`                                         |
| `between(from, to)`        | `where('claimedOn', '>=', from), where('claimedOn', '<=', to)`           |
| `ofBenefit(card, benefit)` | `where('cardInstanceId', '==', card), where('benefitId', '==', benefit)` |

Adding an `orderBy` on another field to any of these would need one. The fold doesn't depend on the order, so sort on the device. Every other collection is read whole. Collection group queries are closed.

## What it costs

- **Each request reads the caller's allowlist entry once**, however many documents it returns or writes. A void adds one read for its claim.
- A request may look up 20 documents across a batch, so a batch of more than 19 voids is refused.
- Opening the app is about ten listeners: ten reads for the entry, and one for each document they return. The persistent cache saves these only when the same listener was connected within the last 30 minutes, so count every opening in full. A household with 500 documents in reach that opens the app 20 times a day, on all devices together, reads about 10,000 of the free 50,000.
- The ledger is the only part that grows. Listen with `since(recentLedgerStart(...))`, and load older years only when someone opens them.

## Restoring a backup

The ledger takes no edit and no delete for anyone, a restore included, and there is no special mode that turns that off. A restore is ordinary creates:

1. Read the whole ledger, and keep the backup's events whose id is new.
2. Write each as the signed-in member: `updatedBy` is theirs, and `originalUpdatedBy` is the first author when that is someone else, otherwise absent. Everything else stays, `updatedAt` too, since `spendToReverse` compares it.
3. Skip a void whose claim is in neither place. A void with another id than `voidIdOf` gives it that one, and is skipped when that exists.
4. Write at most **10 documents in a batch**, with every claim before its void or in the same batch.
5. Then write the cards, with their counters from `restoredSpend`, and the other collections, the settings, the aliases in one write, and the signed-in member's own preferences only.

It isn't atomic. One that stops halfway has added events and no counters yet; running it again skips what is there and finishes, and ends the same.

## Limits

A form should stop at these, since a refused write only says `permission-denied`.

| Value                                                                               | At most                                              |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------- |
| ids                                                                                 | 100: letters, digits, `-`, `_`, not empty            |
| `templateId`, `targetId`                                                            | 200: the same and `/`                                |
| names, labels, cities, programmes, merchants, tiers, cuisines, `reward`, `homeArea` | 200 characters                                       |
| `notes`, a voucher's `description`, a search's `wish`                               | 4,000 characters                                     |
| `url`, `externalUrl`                                                                | 2,000: starts with `http://` or `https://`, one line |
| `timezone`                                                                          | 64 characters                                        |
| amounts in cents                                                                    | 0 to 1,000,000,000                                   |
| `spend.periodKeys`                                                                  | 10                                                   |
| `carriedBy`, `perCardholderMemberIds`, `previousTemplates`, `layout.tabs`           | 20                                                   |
| an offer's `categoryIds`, a search's `results`                                      | 50                                                   |
| each period-keyed map of a card                                                     | 200 periods                                          |
| `capReached`, `chosenCategories`                                                    | 100 rates                                            |
| `attributionHtml`                                                                   | 50,000 characters                                    |
| aliases, both maps together                                                         | 500                                                  |

An optional text that is empty is best left out. An empty `externalUrl`, `url` or id is refused.

## Changing a shape

1. Change the domain type, the sample in `tests/rules/samples.ts`, the rule and this page in one pull request.
2. A new field is optional, or old documents fail the next time anyone edits them: the rules check the whole document after the write.
3. Publish the rules before the app that writes the new field.

`pnpm test:rules` proves the rules on the local emulator, and needs no account.
