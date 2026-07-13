# kaje-agentic-dev — startup welcome banner

This file is the **single source of truth** for the welcome banner shown every time
someone starts `claude` in a repo that uses this kit. The banner is delivered through
Claude Code's `companyAnnouncements` setting (in `.claude/settings.json`), which prints
a message at CLI startup.

You don't edit `.claude/settings.json` by hand — you edit the banner below, then run the
sync script, which renders this banner (substituting the version) into that setting.

## Banner

Everything between the two `BANNER` markers is the literal banner text. `{{VERSION}}` is
replaced with the contents of `kaje-agentic-dev/VERSION` at sync time. Keep it **plain text**
— `companyAnnouncements` does not render Markdown or ANSI colors — and keep lines under
~80 columns so they don't wrap in a normal terminal.

<!-- BANNER:START -->
```
kajecode Agentic Dev Kit v{{VERSION}}
Type / to see every command.

  <arg> = required   [arg] = optional
  slug   = a Jira key (KAP-1234, KAJE-567) or a kebab-case name for non-ticketed work,
           filed under KAP-0000 (add-dark-mode -> KAP-0000-add-dark-mode)
  prompt = free-form description of the task
  target = what to review: current diff (default), a PR number/URL, or a path

  Formal AI-DLC
    /aidlc-reverse-engineering        Analyze an existing repo into brownfield context, then stop.
    /aidlc-inception <slug> [prompt]  Run inception locally (requirements -> stories -> planning -> design).
    /aidlc-construction <slug>        Start/resume the staged build loop against inception artifacts.
    /aidlc-status [slug]              Lifecycle status of AI-DLC efforts (one slug, or all).

  Lightweight dev
    /dev <slug> [prompt]            Plan -> review -> build for small tasks, no full ceremony.
    /dev-status [slug]                Progress of your /dev efforts.

  Review gate (read-only; each writes a findings .md; vpe-specs personas, built-in fallback)
    /vpeng-review [slug] [target]     Principal-engineer review.
    /varch-review [slug] [target]     Architect review.
    /vsec-review  [slug] [target]     Security review.
    /review-gate  [slug] [target]     All three review lenses in parallel, aggregated.

  Utility
    /clear                            Start a fresh conversation, keeping project memory — the per-task reset.
    /commit [message]                 Commit the current diff; writes the message for you (or pass your own). No push.
    /pr [slug]                        Open a PR with a generated description + ticket link.
    /audit-changes [slug]             Capture ad-hoc session work into the AI-DLC audit trail.
    /vpe-specs-sync                   Refresh the vpe-specs context plane (personas + standards).
```
<!-- BANNER:END -->

## How to keep this current (for agents and humans)

When you **add, remove, or rename a skill** (anything under `kaje-agentic-dev/skills/`),
update the banner so the welcome stays accurate:

1. **Edit the banner block above** — add, remove, or rename the matching `/command` line
   under the right group. Keep the one-line description short (it must fit on one terminal
   row). New group? Add a short header line like the existing ones.
2. **Bump the version** in `kaje-agentic-dev/VERSION` if this is a release (plain `X.Y.Z`,
   no leading `v` — the banner adds the `v`).
3. **Regenerate the setting** by running, from the project root:

   ```bash
   bash kaje-agentic-dev/scripts/sync-welcome.sh
   ```

   This reads this file + `VERSION`, substitutes `{{VERSION}}`, and writes the result into
   `.claude/settings.json` under `companyAnnouncements` (other settings keys are preserved).
4. **Keep the docs in sync** — update the skill tables in the root `README.md`
   (the "Default kaje-agentic-dev skills" section) and the registration checklist there.

Notes:
- The sync script is also run automatically by `kaje-agentic-dev/setup.sh` (and therefore by
  the root `install.sh`), so a fresh install picks up the current banner with no extra step.
- `companyAnnouncements` is CLI-only — it shows in the `claude` terminal, not the VS Code
  extension UI.
