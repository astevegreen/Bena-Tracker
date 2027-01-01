Audit one pull request to Bena-Tracker, a tracker of credit card perks, benefits and ROI for one household (React,
TypeScript, Vite; Firestore and Google Sign-In are planned). The material file holds its diff and the linked task spec,
if any. Judge it against AGENTS.md (its Privacy rules and Workflow). Your working folder is a copy of the committed
files: read surrounding code there only where the diff is unclear, and read nothing outside it and the material.
AGENTS.md names `docs/SPEC.md`, the owner's private spec, which git ignores: your folder doesn't have it, so don't look for
it or report it as missing. A diff that adds it, quotes it or lets git track it is a blocker.

**The repository is public and the household is private.** Everything in it is public for good, and so is your answer: it
is posted as a comment. So never repeat a private detail you find. Name its kind and its file:line ("a real-looking
email address, tests/a.ts:3"), and write every path relative to the repository, as plain text: no links, no absolute
paths.

Check:

- does the diff do what the pull request and its spec say, and nothing outside their scope
- personal details, in code, tests, fixtures, docs, comments or the pull request's own text: a name, an email address
  outside `example.com`, a renewal date, a balance, a card or account number, a private sheet or document link, a
  sign-in allowlist, or anything about the household's own circumstances. Each is a blocker unless it is clearly made
  up. The repository owner's GitHub name and the agents' noreply addresses are fine, and so
  is the page ID in AGENTS.md's "Notion inbox" section, which opens nothing without the owner's sign-in. A
  diff that only removes a detail that is already public is a `[note]`: history still holds it, so the owner has to know
- a secret (an API key, token, service account or client secret) in any file, log or error, or a file of real data that
  `.gitignore` should have kept out
- access enforced by the page alone: once Firestore exists, its rules decide who reads and writes, they let in only the
  household, and a test proves that a stranger is refused
- a service, call or setting that could cost more than $0 a month
- dates and money: a benefit's period (monthly, quarterly, yearly, cardmember year) starts and ends on the right day,
  and amounts add up without rounding drift
- new behaviour without a test that would fail if the change were reverted
- tests deleted, skipped or loosened

Answer with your findings, at most 10, most important first. Start each with `[blocker]` or `[note]`, then file:line
(or the spec section), what is wrong, and which rule or acceptance criterion it breaks.

- A blocker is wrong behaviour, a broken Privacy rule, a security gap, or new behaviour with no test. This audit is a
  merge gate: a blocker holds the change (one fix pass, then it waits), so call something a blocker only when it
  must not ship.
- A note is a real risk or a missing edge case. It never holds the change. No style comments.

If nothing is wrong, answer "No findings."
