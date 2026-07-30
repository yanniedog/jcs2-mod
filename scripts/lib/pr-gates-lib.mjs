/**
 * Shared helpers for npm run pr:gates:check (merge-blocking PR gate audit).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasGh, ghJson, repoSlug } from './gh-pr-review-threads.mjs';
import { gateExemptReason } from './pr-gate-exempt.mjs';
import { fetchPrMergeMeta, gateBranchFreshMeta } from './pr-branch-sync.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../..');

export const BOT_GATE_CHECK_NAMES = ['bot-feedback-gate'];
export const PR_CI_CHECK_NAME = 'pr-ci';

const DEFAULT_TIMEOUT_MIN = 35;
const DEFAULT_POLL_SEC = 45;
const MAX_TIMEOUT_MIN = 180;
const MAX_POLL_SEC = 600;

export function normalizePositiveNumber(value, fallback, max = Infinity) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, max);
}

export function parseGateArgs(argv) {
  const out = {
    pr: null,
    watch: false,
    json: false,
    quiet: false,
    timeoutMin: normalizePositiveNumber(
      process.env.PR_GATES_WATCH_MAX_MIN,
      DEFAULT_TIMEOUT_MIN,
      MAX_TIMEOUT_MIN,
    ),
    help: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--watch' || a === '-w') out.watch = true;
    else if (a === '--json') out.json = true;
    else if (a === '--quiet' || a === '-q') out.quiet = true;
    else if (a === '--pr' && argv[i + 1]) out.pr = Number(argv[++i]);
    else if (a.startsWith('--pr=')) out.pr = Number(a.slice(5));
    else if (a === '--timeout-min' && argv[i + 1]) {
      out.timeoutMin = normalizePositiveNumber(argv[++i], DEFAULT_TIMEOUT_MIN, MAX_TIMEOUT_MIN);
    } else if (a.startsWith('--timeout-min=')) {
      out.timeoutMin = normalizePositiveNumber(
        a.slice('--timeout-min='.length),
        DEFAULT_TIMEOUT_MIN,
        MAX_TIMEOUT_MIN,
      );
    }
  }
  if (out.pr != null) {
    const pr = Number(out.pr);
    if (!Number.isInteger(pr) || pr <= 0) {
      out.pr = null;
      out.prError = 'invalid --pr (must be a positive integer)';
    } else {
      out.pr = pr;
    }
  }
  return out;
}

export function prForBranch(branch) {
  if (!branch || branch === 'main') return null;
  try {
    const rows = ghJson(['pr', 'list', '--state', 'open', '--head', branch, '--json', 'number,headRefName,baseRefName,state']);
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  } catch {
    return null;
  }
}

export function resolvePrNumber(prArg) {
  if (prArg && Number.isFinite(prArg) && prArg > 0) {
    const view = ghJson(['pr', 'view', String(prArg), '--json', 'number,state,title,headRefName,baseRefName']);
    if (view.state !== 'OPEN') {
      return { error: `PR #${prArg} is not open (state=${view.state})` };
    }
    return { pr: view };
  }
  const branch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout?.trim();
  const row = prForBranch(branch);
  if (!row) {
    return { error: branch === 'main' ? 'on main — pass --pr <n>' : `no open PR for branch ${branch}` };
  }
  const view = ghJson(['pr', 'view', String(row.number), '--json', 'number,state,title,headRefName,baseRefName']);
  return { pr: view, branch };
}

export function parseRequiredCiResult(result) {
  if (result.status === 8) {
    return { ok: true, pending: true, failed: false, failedNames: [], checks: [] };
  }
  if (result.status !== 0) {
    const msg =
      (result.stderr || '').trim()
      || `gh pr checks exit ${result.status}`;
    if (/no checks reported/i.test(msg) || /no required checks reported/i.test(msg)) {
      return {
        ok: true,
        pending: true,
        missing: true,
        failed: false,
        failedNames: [],
        checks: [],
      };
    }
    return { ok: false, error: msg };
  }
  let checks;
  try {
    checks = JSON.parse(result.stdout || '[]');
  } catch (error) {
    return { ok: false, error: `Invalid required-check JSON: ${error.message}` };
  }
  if (!Array.isArray(checks) || checks.length === 0) {
    return {
      ok: true,
      pending: true,
      missing: true,
      failed: false,
      failedNames: [],
      checks: [],
    };
  }
  let pending = false;
  let failed = false;
  const failedNames = [];
  for (const c of checks) {
    if (c.bucket === 'pending') pending = true;
    if (
      c.bucket === 'fail' ||
      c.bucket === 'cancel' ||
      c.state === 'FAILURE' ||
      c.state === 'ERROR' ||
      c.state === 'CANCELLED'
    ) {
      failed = true;
      failedNames.push(c.name);
    }
  }
  return { ok: true, pending, failed, failedNames, checks };
}

export function fetchRequiredCi(prNumber) {
  const result = spawnSync(
    'gh',
    ['pr', 'checks', String(prNumber), '--required', '--json', 'name,bucket,state'],
    { encoding: 'utf8' },
  );
  return parseRequiredCiResult(result);
}

export function fetchNamedChecks(prNumber, names) {
  const r = spawnSync(
    'gh',
    ['pr', 'checks', String(prNumber), '--json', 'name,bucket,state,completedAt'],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) {
    const msg = (r.stderr || '').trim() || `gh pr checks exit ${r.status}`;
    if (/no checks reported/i.test(msg)) return { found: {}, skipped: true };
    return { found: {}, error: msg };
  }
  const all = JSON.parse(r.stdout || '[]');
  const want = new Set(names.map((n) => n.toLowerCase()));
  const found = {};
  for (const c of all) {
    const lower = (c.name || '').toLowerCase();
    const tail = lower.includes('/') ? lower.slice(lower.lastIndexOf('/') + 1) : lower;
    for (const key of want) {
      if (lower === key || tail === key) found[key] = c;
    }
  }
  return { found };
}

function checkBucketPass(c) {
  if (!c) return null;
  if (c.bucket === 'pass' || c.state === 'SUCCESS') return true;
  if (c.bucket === 'pending' || c.state === 'PENDING' || c.state === 'IN_PROGRESS') return false;
  return false;
}

export function gateCiRequiredResult(ci) {
  if (!ci.ok) {
    return { id: 'ci-required', pass: false, detail: ci.error, action: 'Fix gh auth or repo access; run gh pr checks <n>' };
  }
  if (ci.failed) {
    return {
      id: 'ci-required',
      pass: false,
      detail: `Failed: ${ci.failedNames.join(', ')}`,
      action: 'Fix failing required checks; re-run gh pr checks <n>',
    };
  }
  if (ci.pending) {
    return {
      id: 'ci-required',
      pass: false,
      pending: true,
      detail: ci.missing
        ? 'Required checks pending: no required contexts have reported on this head yet'
        : 'Required checks still pending',
      action: 'Let CI finish, then re-run gh pr checks <n>',
    };
  }
  return { id: 'ci-required', pass: true, detail: 'All required checks passed' };
}

export function gateCiRequired(prNumber) {
  return gateCiRequiredResult(fetchRequiredCi(prNumber));
}

export function gateGithubBotChecks(prNumber) {
  const { found, error, skipped } = fetchNamedChecks(prNumber, BOT_GATE_CHECK_NAMES);
  if (error) {
    return {
      id: 'github-bot-gates',
      pass: false,
      detail: error,
      action: 'Ensure the GitHub Actions workflow pr-bot-feedback-check ran',
    };
  }
  if (skipped || !BOT_GATE_CHECK_NAMES.some((name) => found[name])) {
    return {
      id: 'github-bot-gates',
      pass: true,
      detail: 'No GitHub bot gate checks reported; relying on local wait/thread gates',
      skipped: true,
    };
  }
  const parts = [];
  let pass = true;
  for (const name of BOT_GATE_CHECK_NAMES) {
    const c = found[name];
    if (!c) {
      parts.push(`${name}: not reported yet`);
      pass = false;
      continue;
    }
    const ok = checkBucketPass(c);
    if (ok === true) {
      parts.push(`${name}: pass`);
    } else if (ok === false) {
      parts.push(`${name}: ${c.bucket || c.state}`);
      pass = false;
    } else {
      parts.push(`${name}: ${c.bucket || c.state} (failed)`);
      pass = false;
    }
  }
  return {
    id: 'github-bot-gates',
    pass,
    detail: parts.join('; '),
    action: pass
      ? undefined
      : 'Wait for bot-feedback-gate on GitHub',
  };
}

export function runNodeScript(relPath, extraArgs = [], { env: envOverrides, maxBuffer, timeout } = {}) {
  const script = path.join(REPO_ROOT, relPath);
  const r = spawnSync(process.execPath, [script, ...extraArgs], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...(envOverrides || {}) },
    maxBuffer: maxBuffer || 1024 * 1024,
    timeout: timeout || 120_000,
  });
  return {
    exitCode: r.status ?? 1,
    stdout: (r.stdout || '').trim(),
    stderr: (r.stderr || '').trim(),
  };
}

export function gateWaitForBots(prNumber) {
  const exempt = gateExemptReason(prNumber);
  if (exempt) {
    return {
      id: 'wait-for-bots',
      pass: true,
      detail: `Skipped (${exempt} — human bot review not required)`,
      skipped: true,
    };
  }
  const { exitCode, stderr, stdout } = runNodeScript('wait_for_bots.mjs', ['--pr', String(prNumber)]);
  if (exitCode === 0) {
    return { id: 'wait-for-bots', pass: true, detail: 'Bot wait satisfied (exit 0)', exitCode };
  }
  const msg = stderr || stdout || `exit ${exitCode}`;
  return {
    id: 'wait-for-bots',
    pass: false,
    detail: msg.split('\n').slice(-3).join(' '),
    exitCode,
    action:
      exitCode === 2
        ? `Re-run npm run wait-for-bots -- --pr ${prNumber} after CI settles`
        : `npm run wait-for-bots -- --pr ${prNumber} (exit 1 = missing bots or error — do not merge)`,
  };
}

export function gateBotFeedback(prNumber) {
  const exempt = gateExemptReason(prNumber);
  if (exempt) {
    return {
      id: 'pr-bot-feedback-check',
      pass: true,
      detail: `Skipped (${exempt} — human bot review not required)`,
      skipped: true,
    };
  }
  const { exitCode, stderr, stdout } = runNodeScript('scripts/pr-bot-feedback-check.mjs', [
    '--pr',
    String(prNumber),
    '--quiet',
    '--skip-bot-presence',
  ]);
  if (exitCode === 0) {
    return { id: 'pr-bot-feedback-check', pass: true, detail: 'Thread closure gate passed', exitCode };
  }
  return {
    id: 'pr-bot-feedback-check',
    pass: false,
    detail: (stderr || stdout || `exit ${exitCode}`).split('\n').slice(0, 4).join(' '),
    exitCode,
    action: `Resolve review threads on GitHub; npm run pr:bot-feedback-check -- --pr ${prNumber}`,
  };
}

export function gateShipCloseoutSubgates(waitGate, feedbackGate) {
  const pass = waitGate.pass && feedbackGate.pass;
  const waiting = !pass && waitGate.exitCode === 2 && feedbackGate.pass;
  return {
    id: 'ship-closeout-subgates',
    pass,
    exitCode: pass ? 0 : waiting ? 2 : 1,
    detail: pass
      ? 'Same checks ship:closeout:strict runs on topic branches are clear'
      : 'ship:closeout:strict remains pending until wait and feedback gates pass',
    action: pass ? undefined : 'npm run ship:closeout:strict after the gates above settle',
  };
}

export function gateBranchFresh(prNumber) {
  try {
    return gateBranchFreshMeta(fetchPrMergeMeta(prNumber));
  } catch (e) {
    return { id: 'branch-fresh', pass: false, detail: e.message };
  }
}

export function evaluateGates(prNumber) {
  if (!hasGh()) {
    return {
      prNumber,
      pass: false,
      gates: [
        {
          id: 'gh-auth',
          pass: false,
          detail: 'gh CLI missing or not on PATH',
          action: 'Install GitHub CLI and run gh auth login',
        },
      ],
    };
  }

  const branchFresh = gateBranchFresh(prNumber);
  const ci = gateCiRequired(prNumber);
  const ghBot = gateGithubBotChecks(prNumber);
  const wait = gateWaitForBots(prNumber);
  const feedback = gateBotFeedback(prNumber);
  const closeout = gateShipCloseoutSubgates(wait, feedback);

  const gates = [
    { id: 'gh-auth', pass: true, detail: 'gh available' },
    branchFresh,
    ci,
    ghBot,
    wait,
    feedback,
    closeout,
  ];

  return {
    prNumber,
    pass: gates.every((g) => g.pass),
    gates,
  };
}

export { hasGh, repoSlug };
