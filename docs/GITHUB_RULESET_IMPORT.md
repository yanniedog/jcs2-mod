# Import the GitHub ruleset for `main`

One-time operator setup for the jcs2-mod CI and feedback policy.

```sh
npm run github:bot-gates:operator
npm run github:bot-gates:operator -- --verify-pr <n>
```

Artifact:
[`.github/rulesets/main-bot-gates.json`](../.github/rulesets/main-bot-gates.json)

| Setting | Value |
|---------|-------|
| Required checks | `pr-ci`, `bot-feedback-gate` only |
| Up-to-date branch | Required |
| Conversation resolution | Required |
| Merge method | Squash only |
| GitHub Actions bypass | Always (`actor_id` 15368) |

Reviewer vendors, Qwen/local-LLM checks, and `bot-presence-gate` are advisory
and must not be added to required status checks.

## Import

1. Open **Settings → Rules → Rulesets → New ruleset → Import a ruleset**.
2. Select the JSON artifact above.
3. Confirm the target is `refs/heads/main` / `~DEFAULT_BRANCH`.
4. Confirm the required checks are exactly `pr-ci` and
   `bot-feedback-gate`.
5. Save with enforcement **Active**.
6. Remove duplicate legacy branch protection after the ruleset is active.

## Legacy branch-protection alternative

```sh
npm run branch-protection:apply
npm run branch-protection:apply -- --dry-run
```

The script replaces drifted contexts with the exact two required checks and
removes retired `bot-presence-gate`, `qwen-code-review`, and
`local-llm-review` contexts.

## Verify

```sh
npm run pr:gate-exempt-policy:verify
npm run pr:gate-logic:verify
npm run github:bot-gates:operator
npm run pr:gates:check -- --pr <n>
```

Use those commands as one-shot checks; agents must not add `--watch` loops.
