@AGENTS.md

## Claude Code

AGENTS.md above is shared with Antigravity; keep shared rules there and only Claude-specific ones here.

- **Handoff:** run `/handoff` when the owner says handoff, wrap up, clear or resume; when the handoff hook says the conversation is past the handoff line; when a task is committed and leaves open questions; or when the next request is unrelated. `/handoff resume` picks a note up in a fresh session. Notes outlive the session, so they follow Privacy like a commit.

## Finishing a pull request

Nothing waits for the owner's code review: CI's `verify` check, the `reviewer` agent and agy's second look decide, and `git revert` is the net. There is no SonarCloud here.

1. Before the PR: with the branch committed and `pnpm verify` green, run the `reviewer` agent on `origin/main..<branch>` with the task it implements, and fix its blockers. Then push and open the PR, wait for CI, and fix everything CI and the reviewer found in one push.
2. Bring the branch up to date, since `main` takes only an up-to-date one: merge `origin/main` into it and push. Then last, once, from the PR's own worktree (agy reads the files committed at its `HEAD`, never an ignored or uncommitted one; the PC's temp folder is the exception it can always read, so keep private drafts out of it): `node tools/gemini-audit.mjs pr <n>`. agy always reads a PR that touches a rail (`RAILS` in `tools/gemini/rails.mjs`: settings, agents, workflows, the audit itself, lint, test, format or type config, `package.json`, `.gitignore`, these instruction files), and the same call asks whether it loosens a check. It reads one that touches a high-risk path (`DEEP_PATHS` in the same file) and no rail while over 40% of the Gemini week is left. Any other PR, and Dependabot, prints `merge` without a call. When the owner asked for a loosening in their own words in chat, add `--asked "<their words>"`, without anything private in them. Verdict `fix`: fix its blockers in one push and run it again; it then reads only the changes since.
3. Verdict `merge`, no reviewer blocker, and not labelled `held`: check that `main` requires `verify`: `gh api repos/astevegreen/Bena-Tracker/rules/branches/main --jq '.[].type'` lists `required_status_checks`.
   - It does: `gh pr merge <n> --auto --squash`. If `main` has moved on since, merge `origin/main` into the branch again and push; auto-merge then waits for a green `verify` on that commit. If that merge had a conflict to resolve, turn auto-merge off and run step 2 again, so agy reads the resolution.
   - It doesn't: leave auto-merge off, since GitHub would merge before CI finishes. Wait for a green `verify`, then ask the owner before merging.

   A `merge` with notes still merges now: minor concerns and agy's notes go in a PR comment, or in `docs/follow-ups.md` when they are real work, never into another fix round. One exception: a note about a private detail that is already public goes to the owner in chat at once, not in a comment.

4. A blocker left after the fix pass: comment the blockers, label the PR `held` and leave auto-merge off. Verdict `hold` (the audit says the change loosens a check): the same, with a comment starting `Held: rail audit:`, for the owner, unless the owner asked for that loosening in their own words in chat; then quote them in the comment and merge as in step 3. Verdict `retry` (a rail PR agy could not read): a machine failure, so run it again later and say so; a rail PR never merges without agy's audit.
5. Verdict `second-review` (a high-risk PR off the rails, with the Gemini week at 40% or less or agy unable to answer): run a second, fresh `reviewer` agent, on Opus, with the same prompt as the first and nothing about what the first one found. Check any blocker the verdict's reason quotes from agy yourself. The second reviewer's blockers count like the first's: fix them all in one push and run step 2 again, since the fix may touch a rail; on `second-review` again, a fresh `reviewer` reads the fix. With none left, merge as in step 3. Never merge such a PR on one reader.

End with what changed (behaviour, one bullet each), what proves it, follow-ups added, and anything you could not settle.
