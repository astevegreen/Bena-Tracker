# Backup files

One JSON format serves the export, a restore, the Worker's snapshots and a one-time import of records written by hand. Import this folder with `import()`, so that none of it is in the app's first load.

## The file

```text
{
  "schemaVersion": 1,                          the format's version
  "exportedAt": "2030-01-01T00:00:00.000Z",    when it was made
  "partial": true,                             only in a file that holds some parts (below)
  "data": { "settings", "members", "cards", "ledger", "vouchers", "offers",
            "diningSpots", "enrollments", "aliases", "preferences" }
}
```

The records are the domain types in `src/shared/domain/`, and `schema.ts` holds what each field may contain: the same limits as `firestore.rules`.

- A field the app doesn't know is an error. Dropping it silently would lose what someone typed.
- A file from an older version is changed one version at a time (`migrate.ts`). A file from a newer version is refused, with a message to update the app.
- The largest file is 20 MB.

## What a restore does

It adds records and replaces those with the same `id`. It deletes nothing, so restoring twice equals restoring once.

- The log is never edited. An entry is added when its id is new, as written by whoever restores, with `originalUpdatedBy` naming its first author.
- An undo's id is `void-` and its claim's id. The checker renames one that isn't, and an undo of a claim that is already undone here is not added again.
- A card's spend counters are the ones in the file, plus the claims logged in the app that the file doesn't list, minus the listed ones that were undone since. So a card whose counters already include a claim needs that claim in the file. The preview of a partial file warns when it would add to a counter.
- Only the restoring person's own `preferences` are restored.

## A partial file

A file that says `"partial": true` may leave out any part of `data`, and any field of `settings`. Nothing else is loosened: every record is checked the same, and must be complete.

One thing is stricter. A record that names a card or a person that is neither in the file nor in the household stops the restore, because a log entry with a mistyped id could never be removed.

To write one:

- Use each person's existing id for `cardholderId`, `carriedBy`, `updatedBy` and `addedBy`. An export from the app lists them under `members`.
- `templateId` and `benefitId` are the ids in `catalog/`. The checker doesn't compare them with the catalog, so copy them exactly.
- Give every new record an id of your own (letters, digits, `-` and `_`) and keep it: the same file can then be restored again, and corrected, without doubling anything. A log entry is the exception: its first version stays.
- `periodKey` names the period that was used: `2030` (calendar year), `CY2030` (the cardmember year that starts in 2030), `2030-03`, `2030-Q1`, `2030-H1`, `MY2030-03-15` (a multi-year benefit, by the day of the claim) or `ONCE`.
- Money is in cents.
- Keep the file out of git. `/private/` and `*.private.*` are ignored.

A made-up example:

```json
{
  "schemaVersion": 1,
  "exportedAt": "2030-01-01T00:00:00.000Z",
  "partial": true,
  "data": {
    "cards": [
      {
        "id": "avery-everyday",
        "templateId": "example/everyday",
        "label": "Everyday 1",
        "cardholderId": "avery",
        "carriedBy": ["avery"],
        "isAuthorizedUser": false,
        "openDate": "2028-04-01",
        "renewalDate": "2029-04-01",
        "status": "open"
      }
    ],
    "ledger": [
      {
        "type": "claim",
        "eventId": "import-entry-fee-1",
        "cardInstanceId": "avery-everyday",
        "benefitId": "entry-fee",
        "periodKey": "MY2028-06-15",
        "claimedOn": "2028-06-15",
        "amountCents": 10000,
        "status": "claimed",
        "updatedBy": "avery",
        "updatedAt": "2028-06-15T12:00:00.000Z"
      }
    ],
    "vouchers": [
      {
        "id": "import-night-1",
        "kind": "free_night",
        "program": "Example Hotels",
        "description": "One night",
        "issuedOn": "2029-05-01",
        "expiresOn": "2030-05-01",
        "redeemed": false
      }
    ],
    "diningSpots": [
      {
        "id": "import-spot-1",
        "name": "Example Bistro",
        "city": "Sampleton",
        "program": "resy",
        "addedBy": "avery"
      }
    ]
  }
}
```
