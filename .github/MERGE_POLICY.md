# Merge policy (jcs2-mod)

All PRs to `main` use squash merge with auto-merge when enabled.

## Required checks

The required contexts are exactly:

- `pr-ci` — mod build and surface audit.
- `bot-feedback-gate` — substantive review threads resolved.

Reviewer-vendor, Qwen/local-LLM, and presence checks are advisory and must not
be required. Branches must be up to date and conversations must be resolved.

## Merge command

After `npm run pr:gates:check -- --pr <n>` exits 0:

```sh
gh pr merge <n> --auto --squash --delete-branch
```

Agents use one-shot gate checks and must not run watch or sleep/poll loops.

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
