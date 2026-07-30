# Merge policy (jcs2-mod)

All PRs to `main` use squash merge with auto-merge when enabled.

## Required checks

The required contexts are exactly:

- `pr-ci` — mod build and surface audit.
- `bot-feedback-gate` — substantive review threads resolved.

Reviewer-vendor, Qwen/local-LLM, and presence checks are advisory and must not
be required. Branches must be up to date and conversations must be resolved.
The feedback workflow has no shared concurrency group because GitHub can
replace an older pending run even with cancellation disabled. Runs are
single-shot with a five-minute timeout and execute the checker from the trusted
base revision without persisted checkout credentials. They react to created,
edited, and deleted review comments, and retry a reply-resolution race at most
four times five seconds apart. Closed-PR stale events pass without re-auditing;
PR-state and review API failures exit 2 for rerun.

Gate aggregation derives required contexts from live protection/rules,
preserves configured checks if either policy API is unavailable, retains names
reported by `gh pr checks --required`, and enforces any app/integration binding.
It selects the newest observation from current-head PR checks, check-runs, and
commit statuses. Missing current-head contexts remain pending.

## Arm and park

After the initial draft CI run starts, run:

```sh
npm run pr:arm-and-park -- --pr <n>
```

The command marks the PR ready, verifies that it targets the repository's exact
default branch, syncs it when safely behind, arms squash auto-merge, and
returns once:

Only the explicit arm and guarded merge entrypoints may request draft
promotion. A failed readiness transition is reported as a hard error rather
than being mislabeled as a branch-freshness problem.

- exit 0: gates green;
- exit 2: required CI still settling;
- exit 3: actionable failure;
- exit 1: hard tooling or authentication error.

A PR that merges while auto-merge is being armed returns success. An
unexpected closed-without-merge PR remains actionable.

`npm run pr:merge -- --pr <n>` has the same default-base guard. A feature-branch
base is refused because it can bypass required checks. Never use a bare
`gh pr merge` command to route around the guard.

Agents must not run watch or sleep/poll loops.

## Repository settings

Apply squash-only merge settings with:

```sh
npm run repo-merge-settings:apply
```

Apply the required-check policy with:

```sh
npm run branch-protection:apply
```

The reconciliation replaces drifted contexts with the exact two-check policy,
removing retired `bot-presence-gate`, `qwen-code-review`, and
`local-llm-review` contexts.
Alternatively import
[`.github/rulesets/main-bot-gates.json`](rulesets/main-bot-gates.json).

## Release after merge

Merging to `main` triggers `release-apk`, which publishes `jcs2-mod.apk` and
`jcs2-update.json`. See
[`docs/github-release-automation.md`](../docs/github-release-automation.md).
