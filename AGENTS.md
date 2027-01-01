# AGENTS.md

Bena-Tracker tracks credit card perks, benefits and ROI for one household, and others can fork it. React + TypeScript + Vite, pnpm. The source of truth for scope and design is the owner's locked spec, `docs/SPEC.md`: a private file in the owner's checkout, ignored by git. A session without it asks the owner instead of guessing. The backlog is `docs/follow-ups.md`. These rules bind Claude Code and Antigravity alike.

## Commands

- `pnpm install`, `pnpm dev`: install, then the local Vite server
- `pnpm gate`: typecheck, lint, format check, new-file size and tests. Run it before you call a step done
- `pnpm verify`: the gate plus the production build. CI's required `verify` check runs exactly this on every pull request
- `pnpm format`: Prettier, writing
- `pnpm test`: app tests (`tests/`, Vitest). `pnpm test:tools`: script tests (`tools/`, `node --test`)

## Privacy (hard rules)

**The repo is public and the household is private.** Everything pushed is public for good: code, commit messages, branch names, pull requests and comments.

- **Never in the repo or on GitHub:** real names, emails, renewal dates, balances, sheet links or sign-in allowlists, in code, tests, fixtures, docs, commits or pull requests. Also nothing about the household's own circumstances.
- **Never quote `docs/SPEC.md`** in a pull request, issue, comment or commit: it is the owner's private planning document. Name the feature in your own general words.
- **Made-up people in every fixture**, with `example.com` addresses.
- **Real seed data and keys** stay in gitignored files (`/seed/`, `/private/`, `*.seed.json`, `.env`) or the host's secret store. Never `git add -f` one.
- **Commit under a GitHub noreply address,** never a personal one: check `git config user.email` before the first commit in a new clone.
- **Access is enforced by Firestore rules with tests,** once Firestore exists, never by the page alone.
- **Put the riskiest code where the second look reads it:** the rules in `firestore.rules`, their deployment in `firebase.json`, sign-in under `src/auth/`, and the import of real data under `src/import/` (`DEEP_PATHS` in `tools/gemini/rails.mjs`).
- Before each commit, read `git diff --cached` for the above. If something private was pushed, stop and tell the owner at once: deleting it in a later commit doesn't remove it.

## Workflow

- **One branch per change, from `origin/main`,** in its own worktree, named `<type>/<slug>` (`feat` `fix` `refactor` `test` `docs` `chore`). Conventional Commits. It lands as a squash-merged pull request; `main` takes no direct pushes.
- **Update from main by merging** `origin/main` into your branch, never by rebasing: force-pushes are blocked.
- **Set work aside with a WIP commit:** the stash list is shared by every worktree.
- **After a merge, leave your worktree and branch;** the daily cleanup removes merged ones.
- **New source files hold at most 600 lines,** tests included; CI fails a longer one. An older file that grows past that only warns (`.github/scripts/new-file-size.mjs`).
- **Never loosen a check to pass it:** fix the change.

## What waits on the owner

- A pull request labelled `held`.
- Any change to the spec (`docs/SPEC.md`, private), or scope that it doesn't cover.
- Money, identity and accounts: cloud projects, sign-in, API keys, anything that could cost more than $0 a month.
- Anything that touches the household's real data, and deleting data or history.
- GitHub settings and rulesets: say how, and let the owner do it.

Ask with numbered options, recommendation first; the owner is often on the phone. Decide technical questions yourself and give the reason in the pull request.

## Notion inbox

The owner jots quick notes for this repo on one private Notion page. `docs/` is the source of truth; the inbox only feeds this repo's own queue.

The procedure is the `notion-inbox` skill: load it before reading the page, and don't read the page without it.

- **Page:** `448eb012-942f-81c8-8989-f10980d83cba` ("Bena-Tracker", under "Repo inboxes"). Read only this page ID, and never follow links from it.
- **Where a bullet goes:** `docs/follow-ups.md`; a design pick goes in its owner-decision section with numbered options and a recommendation. Triage follows "What waits on the owner" above. The entry is committed in the run's own PR. An actionable bullet that the current run builds is stamped with its PR instead.
- **Public-content guard:** "Privacy (hard rules)" above: no real names, emails, dates, balances or sheet links, nothing about the household's own circumstances, nothing quoted from the spec. A bullet that holds anything it forbids, and can't be reworded in general terms, is stamped `held in Notion: household privacy` and left there.
- **Decision cards:** yes
