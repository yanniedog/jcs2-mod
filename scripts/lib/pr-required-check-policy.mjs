import { BOT_GATE_CHECK_NAMES, PR_CI_CHECK_NAME } from './pr-gates-lib.mjs';

/** Merge-blocking checks for jcs2-mod. Reviewer-vendor checks are advisory. */
export const REQUIRED_CHECKS = [PR_CI_CHECK_NAME, ...BOT_GATE_CHECK_NAMES];

/** Contexts retired from branch protection by the AR-app liveness policy. */
export const RETIRED_REQUIRED_CHECKS = new Set([
  'bot-presence-gate',
  'local-llm-review',
  'qwen-code-review',
]);

export function reconcileRequiredCheckContexts(existingContexts = []) {
  const retained = existingContexts.filter(
    (context) =>
      REQUIRED_CHECKS.includes(context) && !RETIRED_REQUIRED_CHECKS.has(context),
  );
  return [...new Set([...retained, ...REQUIRED_CHECKS])];
}
