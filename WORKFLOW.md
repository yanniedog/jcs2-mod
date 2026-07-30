# jcs2-mod PR workflow

Human workflow: **draft PR → required CI + feedback gate → squash merge → automatic APK release**.

## 1. Open a draft PR to `main`

Push a topic branch and open a draft PR directly against the default branch. Do
not stack a PR on another feature branch.

Chore PRs (`chore:` / `chore(scope):`) and bot-authored PRs retain the existing
repository exemption from feedback automation.

## 2. Required checks

Branch protection requires exactly:

- `pr-ci` — native bridge, mod launcher smali, and mod-surface verification.
- `bot-feedback-gate` — every substantive review thread is resolved.

Required branches are strict/up to date and conversation resolution remains
enabled.

## 3. Reviewer liveness policy

Cursor, Gemini, Codex, Sourcery, CodeRabbit, Qwen, local LLMs, and similar
reviewers are advisory. Vendor availability, quotas, and self-hosted runner
availability must never block a merge.

`bot-presence-gate`, `qwen-code-review`, and `local-llm-review` are retired
required-check contexts. Do not add them to branch protection or the ruleset.

All substantive findings still need an explicit disposition and resolved
thread, regardless of which reviewer posted them.

## 4. One-shot local checks

Agents use one-shot checks only:

```sh
npm run wait-for-bots -- --pr <n>
npm run pr:bot-feedback-check -- --pr <n>
npm run pr:gates:check -- --pr <n>
```

With the default policy, `wait-for-bots` checks only that required CI has
settled. `--require-bots <list>` is available for an owner-requested diagnostic,
but its result is not part of merge policy.

If a one-shot command reports pending CI, hand ownership to the repository's
safe arm-and-park mechanism when one exists. Do not run agent `--watch`,
sleep/poll, or wait-for-vendor loops.

## 5. Merge

After `npm run pr:gates:check -- --pr <n>` exits 0:

```sh
gh pr merge <n> --auto --squash --delete-branch
```

See [`.github/MERGE_POLICY.md`](.github/MERGE_POLICY.md).

## 6. APK release

`release-apk` runs after a PR is merged to `main`, checks out `main`, builds the
signed APK, and publishes the GitHub Release plus `jcs2-update.json`.

## One-time repository setup

```sh
npm run github:bot-gates:operator
npm run repo-merge-settings:apply
npm run branch-protection:apply
```

The operator validates
[`.github/rulesets/main-bot-gates.json`](.github/rulesets/main-bot-gates.json).
See [`docs/GITHUB_RULESET_IMPORT.md`](docs/GITHUB_RULESET_IMPORT.md).

## Secrets

| Name | Required | Purpose |
|------|----------|---------|
| `BOT_GATE_TOKEN` | Optional | Read PR threads if the default token hits quota |
| `JCS2_KEYSTORE_*`, `JCS2_BASE_APK_URL` | Release only | APK release automation |
