/**
 * Canonical PR merge flags for the jcs2 ship bar.
 * Squash + auto-merge + delete branch is the default for all automation.
 */
import { spawnSync } from 'node:child_process';

export const PR_MERGE_FLAGS = ['--auto', '--squash', '--delete-branch'];

const GH_TIMEOUT_MS = 120_000;

export function mergePullRequest(prNumber, opts = {}) {
  const { dryRun = false, extraArgs = [] } = opts;
  const args = ['pr', 'merge', String(prNumber), ...PR_MERGE_FLAGS, ...extraArgs];
  if (dryRun) {
    return { ok: true, stdout: `gh ${args.join(' ')}`, stderr: '', exitCode: 0 };
  }
  const result = spawnSync('gh', args, { encoding: 'utf8', timeout: GH_TIMEOUT_MS });
  if (result.error?.code === 'ETIMEDOUT') {
    return {
      ok: false,
      stdout: '',
      stderr: `gh timed out after ${GH_TIMEOUT_MS}ms`,
      exitCode: 1,
    };
  }
  if (result.error) {
    return {
      ok: false,
      stdout: '',
      stderr: result.error.message,
      exitCode: 1,
    };
  }
  return {
    ok: result.status === 0,
    stdout: (result.stdout || '').trim(),
    stderr: (result.stderr || '').trim(),
    exitCode: result.status ?? 1,
  };
}

export function mergeCommandLine(prNumber) {
  return `gh pr merge ${prNumber} ${PR_MERGE_FLAGS.join(' ')}`;
}
