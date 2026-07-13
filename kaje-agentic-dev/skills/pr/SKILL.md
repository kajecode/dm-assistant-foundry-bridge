---
name: pr
description: Open a pull request from the current branch with a generated description and ticket link — the handoff step after /dev or /aidlc-construction. Use when the user types "/pr [slug]". Drafts the PR title and body, references the slug/ticket and any review findings, and opens it via gh after you confirm. Never merges.
argument-hint: "[slug]"
allowed-tools: [Bash, Read, Glob, Grep]
---

# /pr — Open a Pull Request

The user invoked this with: $ARGUMENTS

Drafts and opens a PR for the current work. You confirm before it's created; this skill **never merges** and never touches production.

## Step 1: Resolve Context

- **Slug**: if given, normalize it; else infer from the current branch name.
- Determine the base branch and the current (local) branch (`git branch --show-current`).
- Read the change: `git log <base>..HEAD` and `git diff <base>...HEAD` for a summary.
- If a slug maps to a task, read `kaje-agentic-dev/aidlc-docs/tasks/<slug>/construction/dev-plan.md` (for `/dev` work) and any latest `construction/reviews/*.md` to reference.
- If the slug is a Jira key and a Jira MCP is connected, fetch the ticket title/URL.

## Step 2: Preflight

- Ensure the branch is pushed (`git push -u origin <branch>` if needed). **If a push is rejected because the remote diverged, STOP and tell the user — do not stash, rebase, or reset.**
- **Resolve the remote head branch** — do NOT assume it matches the local branch name. After the branch is pushed, read the pushed ref and strip the remote prefix:

  ```bash
  # e.g. local "KAJE-000" but push maps to "feature/KAJE-000"
  git rev-parse --abbrev-ref --symbolic-full-name '@{push}' | sed 's#^[^/]*/##'
  ```

  Use this resolved value as `<head>` in Step 4. If `@{push}` cannot be resolved (no upstream configured), fall back to the local branch name.
- Require the `gh` CLI (authenticated). If unavailable, output the PR title/body for the user to open manually.

## Step 3: Draft the PR

- **Title**: concise, referencing the ticket key if present (e.g. `KAJE-1234: fix flaky S3 retry`).
- **Body**: what changed and why; link the Jira ticket; summarize the review status and link the findings doc if one exists; note testing/verification done. Keep it factual.
- **Commit/PR hygiene**: no `Co-Authored-By` lines, no "Generated with…" attribution footers.

## Step 4: Confirm and Open

Show the drafted title and body and ask the user to confirm. On confirmation, open it:

```bash
gh pr create --title "<title>" --body "<body>" --base <base> --head <head>
```

Do **not** merge. Print the PR URL. If a task scope exists, append a one-line note to its `audit.md`.
