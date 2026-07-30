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
const feedbackConcurrencyGroup = feedbackWorkflow
  .split(/\r?\n/)
  .find((line) => /^\s*group:/.test(line));
if (!feedbackConcurrencyGroup?.includes('github.event.pull_request.number')) {
  failures.push('feedback workflow concurrency must group by PR number');
}
if (/head\.sha|github\.sha/.test(feedbackConcurrencyGroup || '')) {
  failures.push('feedback workflow concurrency must not include a head SHA');
}
if (!/^\s*cancel-in-progress:\s*false\s*$/m.test(feedbackWorkflow)) {
  failures.push('feedback workflow must let the active required check finish');
}
if (/^\s*queue\s*:/m.test(feedbackWorkflow)) {
  failures.push('feedback workflow must not use queue:max serialization');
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
