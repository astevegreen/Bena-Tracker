# AGENTS.md

Bena-Tracker tracks credit card perks, benefits and ROI for one household, and others can fork it. React + TypeScript + Vite, pnpm. `docs/SPEC.md` is the owner's locked spec: the source of truth for scope and design. The backlog is `docs/follow-ups.md`. These rules bind Claude Code and Antigravity alike.

## Commands

- `pnpm install`, `pnpm dev`: install, then the local Vite server
- `pnpm gate`: typecheck, lint, format check, new-file size and tests. Run it before you call a step done
- `pnpm verify`: the gate plus the production build. CI's required `verify` check runs exactly this on every pull request
- `pnpm format`: Prettier, writing
- `pnpm test`: app tests (`tests/`, Vitest). `pnpm test:tools`: script tests (`tools/`, `node --test`)

## Privacy (hard rules)

**The repo is public and the household is private.** Everything pushed is public for good: code, commit messages, branch names, pull requests and comments.

- **Never in the repo or on GitHub:** real names, emails, renewal dates, balances, sheet links or sign-in allowlists, in code, tests, fixtures, docs, commits or pull requests. Also nothing about the household's own circumstances.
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
- Any change to `docs/SPEC.md`, or scope that it doesn't cover.
- Money, identity and accounts: cloud projects, sign-in, API keys, anything that could cost more than $0 a month.
- Anything that touches the household's real data, and deleting data or history.
- GitHub settings and rulesets: say how, and let the owner do it.

Ask with numbered options, recommendation first; the owner is often on the phone. Decide technical questions yourself and give the reason in the pull request.
