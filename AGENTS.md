<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Masroof ticket workflow

Use this workflow for `to-tickets` and subsequent implementation of its GitHub issues.

1. Verify the Git remote and authenticated GitHub login. Assign the parent and each new ticket to `Ahmed-ElKashif` unless the user specifies another assignee. Preserve existing assignees. Verify the Assignees field separately from the author and closing actor.
2. Follow the skill's approval step. Publish approved slices as sub-issues with native dependencies, the configured triage label and individual, observable acceptance checkboxes. Verify the published relationships and assignment.
3. Work one unblocked ticket at a time. Read the live issue, comments, applicable ADRs and repository instructions. Use fresh worker contexts for disjoint implementation work, an independent reviewer and a verifier. Resolve findings and wait for all edits to finish before staging.
4. Before **each commit**, apply `clean-code-guard`, `test-guard` and `docs-guard` to the final diff. Check responsibilities and complexity, exercise observable success and failure paths, and verify affected documentation against actual behavior. Review production files above 300 lines for separate responsibilities. Run relevant tests, typechecks and lint. Inspect the staged diff and run `git diff --cached --check`. Fix blockers and rerun affected checks. Stage only the ticket's changes.
5. Before **each push**, recheck all three guards against the outgoing commits. Confirm that the reviewed and tested changes match the commits, the branch and remote are correct, and no late worker edits were missed. Repeat affected reviews and checks if anything changed. Record any unavailable checks or unresolved findings accurately.
6. After an authorized push, verify the remote commit. Read the latest issue body, preserve other edits, and mark each verified acceptance criterion with `- [x]`. Add a comment with the commit link, evidence for each criterion and any limitations. Leave unverified items unchecked and the issue open. Verify the saved checklist and assignee before closing, then confirm GitHub reports the issue closed before moving on.
7. Reconcile the parent checklist against the delivered features and closed sub-issues before closing the parent. Report any blockers explicitly.

### Acceptance audits and handoff between sessions

- When the user requests a solo audit, stop active subagents and finish verification personally. Resume fresh implementation, review and verification subagents only after that audit, unless the user directs otherwise.
- Evaluate every checkbox independently, including the automated behavior tests, applicable ADRs and file-responsibility review. Record the relevant test scenarios, decision checks and oversized-file findings for each ticket. Never infer completion from a ticket number, a prior closure or a passing suite alone.
- At handoff or session start, reconcile the working tree and remote with the live parent, sub-issues, assignments, comments and checklists. Correct gaps before advancing. Preserve unrelated edits. Follow the user's push and closure authorization for the current task.
