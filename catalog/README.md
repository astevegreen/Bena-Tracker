# Card catalog

Public facts about cards, one JSON file each. Nothing about any household goes here.

| Folder         | One file per                                  |
| -------------- | --------------------------------------------- |
| `cards/`       | card, as `cards/<issuer>/<card>.json`         |
| `protections/` | shared insurance rule, without a card's limit |
| `loyalty/`     | hotel, airline or car rental programme        |
| `currencies/`  | points, miles or cash                         |
| `categories/`  | spending category                             |

The `id` in a file is its path under the folder, without `.json`. Start each file with `$schema`, a
relative path to `schema/<kind>.schema.json`, so your editor checks it as you type.

## Add a card

1. Copy a card of the same issuer or shape to `cards/<issuer>/<card>.json`.
2. Read every fact on the issuer's own current pages. Leave out what you can't read there.
3. Write names and terms in your own short words. Never copy the issuer's text.
4. List the pages in `sources`, each with the day you read it. A benefit, protection or perk read on
   another page gets its own `source`.
5. Give exactly one earning rate the category `everything-else`.

Money is in whole cents. A rate for some merchants only lists them in `merchants`, and a promotion has
an `effectiveTo`.

## Add a shared rule

Add one file under `protections/` (or `loyalty/`, `currencies/`, `categories/`) with a neutral
summary. A card then names it by id, and puts its own limits and terms next to the name.

## Change a benefit

Never rewrite what applied before: past claims read it. Give the old entry an `effectiveTo`, and add
a new entry with the **same `id`** and a later `effectiveFrom`. Versions of one id never overlap. A
benefit that ends gets an `effectiveTo` and no successor. Earning rates have no history: replace
them.

## Check it

```sh
pnpm test:catalog     # every file against its schema and the cross-references
pnpm catalog:schema   # only after changing tools/catalog/schema.ts
```
