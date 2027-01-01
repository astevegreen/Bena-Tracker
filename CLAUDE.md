@AGENTS.md

## Claude Code

AGENTS.md above is shared with Antigravity; keep shared rules there and only Claude-specific ones here.

- **Handoff:** run `/handoff` when the owner says handoff, wrap up, clear or resume; when the handoff hook says the conversation is past the handoff line; when a task is committed and leaves open questions; or when the next request is unrelated. `/handoff resume` picks a note up in a fresh session. Notes outlive the session, so they follow Privacy like a commit.

## Finishing a pull request

Nothing waits for the owner's code review: CI's `verify` check and the `reviewer` agent decide, and `git revert` is the net. There is no SonarCloud and no Antigravity second look here.

1. Before the PR: with the branch committed and `pnpm verify` green, run the `reviewer` agent on `origin/main..<branch>` with the task it implements, and fix its blockers. Then push and open the PR.
2. No reviewer blocker left, and not labelled `held`: check that `main` requires `verify`: `gh api repos/astevegreen/Bena-Tracker/rules/branches/main --jq '.[].type'` lists `required_status_checks`.
   - It does: `gh pr merge <n> --auto --squash`.
   - It doesn't: leave auto-merge off, since GitHub would merge before CI finishes. Wait for a green `verify`, then ask the owner before merging.
3. Minor concerns go in a PR comment, or in `docs/follow-ups.md` when they are real work.
4. A blocker left after the fix pass: comment the blockers, label the PR `held` and leave auto-merge off, for the owner.

End with what changed (behaviour, one bullet each), what proves it, follow-ups added, and anything you could not settle.
