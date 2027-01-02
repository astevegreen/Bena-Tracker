# D1 migrations

`wrangler d1 migrations apply` runs each `NNNN_name.sql` here once, in the order of their numbers, and remembers it by
file name. Each part of the Worker numbers within its own block, so pull requests written side by side never pick the
same number:

| Block       | For                             |
| ----------- | ------------------------------- |
| `0100–0199` | capture inbox and tokens        |
| `0200–0299` | calendar feed                   |
| `0300–0399` | push subscriptions              |
| `0400–0499` | snapshots                       |
| `0500–0599` | AI call counters                |
| `0900–0999` | anything else, or more than one |

- Take the next free number of the block. A later migration may have a lower number than one already applied, so a
  migration uses only tables of its own block.
- A merged migration is never edited: add another one.
- `tests/worker/migrations.test.ts` checks the names and applies them all to an empty database.
