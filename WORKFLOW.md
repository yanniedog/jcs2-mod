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

`bot-feedback-gate` deliberately has no workflow concurrency group. GitHub can
replace an older pending run even when `cancel-in-progress` is false, which can
discard a review event and leave the required context stale. Each event instead
runs independently with a five-minute timeout, checking out the trusted PR base
revision without persisted credentials so PR-supplied scripts cannot judge
their own threads. Review-comment creation, edits, and deletion all trigger the
gate; a reply-resolution race gets at most four attempts five seconds apart.
Stale review events for a closed PR exit successfully, while PR-state or review
API failures exit 2 for a clean rerun.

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

Gate aggregation reads the required contexts from live branch protection and
rules, retaining the configured fallback if either policy API is unavailable
and any extra names reported by `gh pr checks --required`. App- or
integration-bound requirements only match observations from that identity. It
then evaluates the newest check-run or commit-status observation bound to the
exact current PR head. A context that has not reported on that head is pending,
never implicitly successful.

Do not run agent `--watch`, sleep/poll, or wait-for-vendor loops.

## 5. Arm and park

After initial CI starts, run:

```sh
npm run pr:arm-and-park -- --pr <n>
```

This one-shot command marks a draft ready, fails closed unless the PR targets
the verified default branch, safely syncs a behind branch, arms squash
auto-merge with head-branch deletion, and classifies the remaining state:

Draft promotion is opt-in inside the shared helper: only the explicit
`pr:arm-and-park` and guarded `pr:merge` entrypoints request it. A readiness
failure is a hard tooling error and reports the underlying `gh pr ready`
diagnostic.

- exit 0 — gates green;
- exit 2 — required CI is still settling; keep ownership without polling;
- exit 3 — fix CI, conflicts, or review threads, then run it once again;
- exit 1 — hard tooling or authentication error.

If GitHub merges the PR while the command is arming auto-merge, that terminal
state is success. An unexpected closed-without-merge state remains actionable.

`npm run pr:merge -- --pr <n>` enforces the same exact-default-base guard.
Never route around either guard with a hand-written `gh pr merge` command.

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
