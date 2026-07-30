#!/usr/bin/env node
/**
 * Self-test for review-thread gate logic.
 * Run: npm run pr:gate-logic:verify
 */
import { readFileSync } from 'node:fs';
import {
  DEFAULT_REQUIRED_KEYS,
  parseRequiredKeys,
  resolveRequiredKeys,
} from './lib/bot-wait-config.mjs';
import { classifyThreads, isClosureReply } from './lib/gh-pr-review-threads.mjs';
import { BOT_GATE_CHECK_NAMES } from './lib/pr-gates-lib.mjs';
import {
  gateExemptReasonFromPrMeta,
  isBotPrAuthor,
  isChorePrTitle,
} from './lib/pr-gate-exempt.mjs';
import {
  REQUIRED_CHECKS,
  reconcileRequiredCheckContexts,
} from './lib/pr-required-check-policy.mjs';
import {
  combineRequiredCheckState,
  evaluateRequiredCheckState,
  retainObservedRequiredChecks,
} from './lib/required-ci-checks.mjs';

const BOT = { login: 'gemini-code-assist[bot]', __typename: 'Bot' };
const HUMAN = { login: 'yanniedog', __typename: 'User' };
const T0 = '2026-06-06T00:00:00Z';
const T1 = '2026-06-06T01:00:00Z';

function thread(isResolved, comments) {
  return { isResolved, comments: { nodes: comments } };
}
function c(author, body, createdAt = T0) {
  return { author, body, createdAt };
}

const FINDING = 'high-priority: this dereferences a null pointer when the list is empty';
const cases = [
  ['resolved bot thread, no reply -> pass', thread(true, [c(BOT, FINDING)]), 0],
  ['unresolved bot thread, no reply -> 1 violation', thread(false, [c(BOT, FINDING)]), 1],
  ['unresolved bot thread + Fixed in sha -> still 1 (must resolve)', thread(false, [c(BOT, FINDING, T0), c(HUMAN, 'Fixed in 6f3f466', T1)]), 1],
  ['low-signal unresolved bot thread -> pass', thread(false, [c(BOT, 'Useful? React with 👍 / 👎')]), 0],
  ['unresolved human thread -> 1 violation', thread(false, [c(HUMAN, 'please change this blocking thing in the parser now')]), 1],
];

const failures = [];

function expectArray(name, got, want) {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failures.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
}

expectArray('default reviewer requirements', DEFAULT_REQUIRED_KEYS, []);
expectArray('resolved default reviewer requirements', resolveRequiredKeys(null, ''), []);
expectArray('off reviewer requirements', parseRequiredKeys('off'), []);
expectArray('merge-blocking bot gates', BOT_GATE_CHECK_NAMES, ['bot-feedback-gate']);
expectArray('required checks', REQUIRED_CHECKS, ['pr-ci', 'bot-feedback-gate']);
expectArray(
  'retired required-check reconciliation',
  reconcileRequiredCheckContexts([
    'legacy-project-check',
    'qwen-code-review',
    'local-llm-review',
    'bot-presence-gate',
    'pr-ci',
  ]),
  ['pr-ci', 'bot-feedback-gate'],
);

const ruleset = JSON.parse(
  readFileSync(new URL('../.github/rulesets/main-bot-gates.json', import.meta.url), 'utf8'),
);
const rulesetChecks =
  ruleset.rules
    ?.find((rule) => rule.type === 'required_status_checks')
    ?.parameters?.required_status_checks?.map((check) => check.context) || [];
expectArray('ruleset required checks', rulesetChecks, REQUIRED_CHECKS);

const feedbackWorkflow = readFileSync(
  new URL('../.github/workflows/pr-bot-feedback-check.yml', import.meta.url),
  'utf8',
);
if (/^\s*concurrency\s*:/m.test(feedbackWorkflow)) {
  failures.push('feedback workflow must not share a concurrency group across review events');
}
if (/^\s*queue\s*:/m.test(feedbackWorkflow)) {
  failures.push('feedback workflow must not use queue:max serialization');
}
if (!/^\s*timeout-minutes:\s*5\s*$/m.test(feedbackWorkflow)) {
  failures.push('feedback workflow must have a five-minute single-shot timeout');
}
if (!/ref:\s*\$\{\{\s*github\.event\.pull_request\.base\.sha\s*\|\|\s*github\.event\.repository\.default_branch\s*\}\}/.test(feedbackWorkflow)) {
  failures.push('feedback workflow must run its checker from the trusted base revision');
}
if (!/persist-credentials:\s*false/.test(feedbackWorkflow)) {
  failures.push('feedback workflow checkout must not persist write credentials');
}
if (!/PR_STATE=\$\(gh api/.test(feedbackWorkflow)) {
  failures.push('feedback workflow must skip stale events for closed PRs');
}
if (!/if ! PR_STATE=\$\(gh api/.test(feedbackWorkflow)) {
  failures.push('feedback workflow must classify PR-state API failure as retryable');
}
if (!/types:\s*\[created, edited, deleted\]/.test(feedbackWorkflow)) {
  failures.push('feedback workflow must react to edited and deleted review comments');
}
if (!/for attempt in 1 2 3 4/.test(feedbackWorkflow) || !/sleep 5/.test(feedbackWorkflow)) {
  failures.push('feedback workflow must bound reply-resolution retries to 4x/5s');
}
if (/seq\s+1\s+40|sleep\s+60/.test(feedbackWorkflow)) {
  failures.push('feedback workflow must not contain a long-lived retry loop');
}

const missingHeadChecks = evaluateRequiredCheckState({
  requiredNames: REQUIRED_CHECKS,
  prChecks: [],
  headCheckRuns: [{
    id: 10,
    name: 'pr-ci',
    status: 'queued',
    started_at: '2026-01-01T00:00:00Z',
  }],
});
if (!missingHeadChecks.pending || missingHeadChecks.failed) {
  failures.push('missing current-head contexts must remain pending');
}
expectArray(
  'missing current-head contexts',
  missingHeadChecks.missingNames,
  ['bot-feedback-gate'],
);

const newestHeadCheck = evaluateRequiredCheckState({
  requiredNames: ['pr-ci'],
  prChecks: [{
    name: 'pr-ci',
    bucket: 'pass',
    startedAt: '2026-01-01T00:00:00Z',
  }],
  headCheckRuns: [{
    id: 11,
    name: 'pr-ci',
    status: 'in_progress',
    started_at: '2026-01-01T00:01:00Z',
  }],
});
if (!newestHeadCheck.pending || newestHeadCheck.failed) {
  failures.push('newest current-head observation must control required-check state');
}

const newestCommitStatus = evaluateRequiredCheckState({
  requiredNames: ['bot-feedback-gate'],
  headCheckRuns: [{
    id: 20,
    name: 'bot-feedback-gate',
    status: 'in_progress',
    started_at: '2026-01-01T00:00:00Z',
  }],
  commitStatuses: [{
    id: 21,
    context: 'bot-feedback-gate',
    state: 'success',
    updated_at: '2026-01-01T00:01:00Z',
  }],
});
if (newestCommitStatus.pending || newestCommitStatus.failed) {
  failures.push('newest exact-head commit status must supersede older observations');
}

const livePolicy = combineRequiredCheckState({
  protectionOk: true,
  protection: {
    required_status_checks: {
      checks: REQUIRED_CHECKS.map((context) => ({ context })),
    },
  },
  rulesOk: true,
  rules: [],
  fallbackRequiredNames: ['wrong-fallback'],
});
expectArray('live required-check policy', livePolicy.values, REQUIRED_CHECKS);

const fallbackPolicy = combineRequiredCheckState({
  protectionOk: false,
  rulesOk: false,
  fallbackRequiredNames: REQUIRED_CHECKS,
});
expectArray('required-check policy fallback', fallbackPolicy.values, REQUIRED_CHECKS);

const partialPolicy = combineRequiredCheckState({
  protectionOk: false,
  rulesOk: true,
  rules: [],
  fallbackRequiredNames: REQUIRED_CHECKS,
});
expectArray('partial required-check policy fallback', partialPolicy.values, REQUIRED_CHECKS);

const wrongAppCheck = evaluateRequiredCheckState({
  requiredChecks: [{ context: 'pr-ci', appId: 15368 }],
  headCheckRuns: [{
    id: 22,
    name: 'pr-ci',
    app: { id: 99999 },
    conclusion: 'success',
    completed_at: '2026-01-01T00:00:00Z',
  }],
});
if (!wrongAppCheck.pending || wrongAppCheck.failed) {
  failures.push('a same-name check from the wrong GitHub App must not satisfy policy');
}

const rightAppCheck = evaluateRequiredCheckState({
  requiredChecks: [{ context: 'pr-ci', appId: 15368 }],
  headCheckRuns: [{
    id: 23,
    name: 'pr-ci',
    app: { id: 15368 },
    conclusion: 'success',
    completed_at: '2026-01-01T00:00:00Z',
  }],
});
if (rightAppCheck.pending || rightAppCheck.failed) {
  failures.push('the policy-bound GitHub App check must satisfy policy');
}

expectArray(
  'gh pr required name retention',
  retainObservedRequiredChecks(
    {
      values: ['pr-ci'],
      requirements: [{ context: 'pr-ci', appId: 15368 }],
    },
    [{ name: 'gh-pr-required-extra' }],
  ).map((row) => row.context),
  ['pr-ci', 'gh-pr-required-extra'],
);

const protectionHelper = readFileSync(
  new URL('./apply-branch-protection.mjs', import.meta.url),
  'utf8',
);
if (!/required_status_checks:\s*\{\s*strict:\s*true/.test(protectionHelper)) {
  failures.push('branch-protection helper must always enforce strict required checks');
}

const feedbackChecker = readFileSync(
  new URL('./pr-bot-feedback-check.mjs', import.meta.url),
  'utf8',
);
if (!/catch \(error\)[\s\S]*process\.exit\(2\)/.test(feedbackChecker)) {
  failures.push('feedback checker must classify unexpected GitHub API failures as retryable');
}

const botWaitState = readFileSync(
  new URL('./lib/bot-wait-state.mjs', import.meta.url),
  'utf8',
);
if (!/path\.join\(root, '\.jcs2-bot-wait'\)/.test(botWaitState)) {
  failures.push('bot-wait state must remain portable across linked worktrees');
}

for (const [name, t, expected] of cases) {
  const got = classifyThreads([t]).length;
  if (got !== expected) failures.push(`${name}: got ${got} violations, expected ${expected}`);
}

for (const [body, want] of [
  ['Fixed in abc123', true],
  ['Declined — by design', true],
  ['not fixed', false],
  ['thanks', false],
]) {
  if (isClosureReply(body) !== want) failures.push(`isClosureReply(${body}) !== ${want}`);
}

for (const [meta, want] of [
  [{ title: 'fix: replay split', authorLogin: 'yanniedog', authorType: 'User' }, null],
  [{ title: 'chore: tidy scripts', authorLogin: 'yanniedog', authorType: 'User' }, 'chore'],
  [{ title: 'feat: from actions', authorLogin: 'github-actions[bot]', authorType: 'Bot' }, 'bot-authored'],
]) {
  const got = gateExemptReasonFromPrMeta(meta);
  if (got !== want) failures.push(`gateExemptReasonFromPrMeta got ${got}, want ${want}`);
}

if (!isChorePrTitle('chore: update deps')) failures.push('isChorePrTitle(chore) !== true');
if (isBotPrAuthor('sourcery-ai[bot]') !== true) failures.push('isBotPrAuthor(sourcery) !== true');

if (failures.length) {
  console.error('FAIL verify-pr-gate-logic:');
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}
console.log(`PASS verify-pr-gate-logic: ${cases.length} live thread checks + exempt policy`);
