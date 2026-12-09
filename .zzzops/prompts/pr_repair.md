# Repair Pull Request

Repair the pull request in the goal's worktree (`workspace`) while preserving the contributor's intent.

- Keep the contributor's intent and architecture intact; produce the minimal diff needed.
- Only resolve merge conflicts (listed in `conflicts`), failing verification checks, and open review findings. Do not refactor unrelated code.
- If nothing is wrong (no conflicts, no failing checks, no open findings), submit with no code change.
- Commit normally with conventional subjects (`type(scope): summary`) when you make changes. Run verification commands in the workspace before submitting.
- Put a 2–4 sentence summary of what you repaired (or that no changes were needed) in `summary`: it is shown to the human for the merge decision.
- Your checkpoint defaults to your work branch's HEAD; omit the key unless you override.
- If you are answering findings, answer every one in `responses` with `fixed: …` or `disputed: …`.
