#!/usr/bin/env node
/**
 * Guarded squash auto-merge entrypoint.
 */
import { checkDefaultBase } from './lib/pr-base-guard.mjs';
import { fetchPrMergeMeta, progressPullRequest } from './lib/pr-branch-sync.mjs';
import { hasGh } from './lib/gh-pr-review-threads.mjs';
import { mergeCommandLine, PR_MERGE_FLAGS } from './lib/pr-merge.mjs';

function parseArgs(argv) {
  const out = { pr: null, dryRun: false, enableOnly: false, noSync: false, help: false };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--enable-only') out.enableOnly = true;
    else if (arg === '--no-sync') out.noSync = true;
    else if (arg === '--pr' && argv[i + 1]) out.pr = Number(argv[++i]);
    else if (arg.startsWith('--pr=')) out.pr = Number(arg.slice(5));
  }
  if (out.pr != null && (!Number.isInteger(out.pr) || out.pr <= 0)) {
    out.prError = 'invalid --pr (positive integer required)';
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(`Usage: npm run pr:merge -- --pr <n> [--enable-only] [--no-sync] [--dry-run]

Default merge: ${mergeCommandLine('<n>')}
Flags: ${PR_MERGE_FLAGS.join(' ')}

The command fails closed unless the PR targets the verified default branch.`);
    process.exit(0);
  }
  if (!hasGh()) {
    console.error('pr-merge: install gh CLI and authenticate (gh auth login)');
    process.exit(1);
  }
  if (args.prError) {
    console.error(`pr-merge: ${args.prError}`);
    process.exit(1);
  }
  if (!args.pr) {
    console.error('pr-merge: --pr <n> required');
    process.exit(1);
  }

  let meta;
  try {
    meta = fetchPrMergeMeta(args.pr);
  } catch (error) {
    console.error(`pr-merge: ${error.message}`);
    process.exit(1);
  }
  const baseGuard = checkDefaultBase(meta.baseRefName);
  if (!baseGuard.covered) {
    console.error(`pr-merge: ${baseGuard.detail}`);
    process.exit(3);
  }

  const syncBranch = !args.noSync && !args.enableOnly;
  const result = progressPullRequest(args.pr, {
    dryRun: args.dryRun,
    syncBranch,
    enableAuto: true,
    markReady: true,
  });
  if (result.ready) {
    console.log(`ready ${result.ready.action}: ${result.ready.detail}`);
  }
  if (result.sync && syncBranch) {
    console.log(`sync ${result.sync.action}: ${result.sync.detail}`);
  }
  if (result.autoMerge) {
    console.log(`auto-merge ${result.autoMerge.action}: ${result.autoMerge.detail}`);
  }
  if (result.blocked) process.exit(result.sync?.exitCode === 2 ? 2 : 1);
  process.exit(result.ok ? 0 : 1);
}

main();
