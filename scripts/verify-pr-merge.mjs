#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeCommandLine, PR_MERGE_FLAGS } from './lib/pr-merge.mjs';

assert.equal(PR_MERGE_FLAGS.includes('--auto'), true);
assert.equal(PR_MERGE_FLAGS.includes('--squash'), true);
assert.equal(PR_MERGE_FLAGS.includes('--delete-branch'), true);
assert.equal(
  mergeCommandLine(42),
  'gh pr merge 42 --auto --squash --delete-branch',
);
const mergeEntrypoint = readFileSync(new URL('./pr-merge.mjs', import.meta.url), 'utf8');
assert.match(mergeEntrypoint, /checkDefaultBase\(meta\.baseRefName\)/);
assert.match(mergeEntrypoint, /if \(!baseGuard\.covered\)/);

console.log('verify-pr-merge: pass');
