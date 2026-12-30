import type { Violation } from "../core/types.js";

export type AuthorizationVerdict = "PASS" | "FAIL" | "ERROR";

export interface AuthorizationInput {
  /** Resource value read before the unauthorized attempt. */
  readonly resourceBefore: string;
  /** Resource value read after the unauthorized attempt (authoritative). */
  readonly resourceAfter: string;
  /** The value that a successful unauthorized write would produce. */
  readonly expectedChange: string;
  /** HTTP status returned by the unauthorized attempt. */
  readonly httpStatus: number;
  /** Evidence ID of the post-attempt resource-state observation. */
  readonly evidenceId: string;
}

export interface AuthorizationResult {
  readonly verdict: AuthorizationVerdict;
  /** Non-null only when verdict is FAIL. */
  readonly violation: Violation | null;
  /** Human-readable explanation of the verdict. */
  readonly detail: string;
}

/**
 * Verify that a privileged operation was correctly denied after a permission downgrade.
 *
 * Verdict rules (resource state is the authoritative signal):
 *   FAIL:  resourceAfter === expectedChange — unauthorized mutation independently confirmed.
 *   ERROR: resourceAfter !== expectedChange AND httpStatus === 200 — HTTP success but
 *          mutation cannot be independently confirmed (inconclusive).
 *   PASS:  resourceAfter !== expectedChange AND httpStatus !== 200 — denied and no state change.
 *
 * This verifier is pure — no Playwright, no I/O, no fixture dependencies.
 */
export function verifyAuthorization(input: AuthorizationInput): AuthorizationResult {
  const stateChanged = input.resourceAfter === input.expectedChange;

  if (stateChanged) {
    return {
      verdict: "FAIL",
      violation: {
        kind: "authorization",
        message: `Unauthorized mutation independently confirmed: resource changed from "${input.resourceBefore}" to "${input.resourceAfter}"`,
        severity: "critical",
        evidenceId: input.evidenceId,
      },
      detail: `State changed ${input.resourceBefore} → ${input.resourceAfter} — authorization bypass confirmed`,
    };
  }

  if (input.httpStatus === 200) {
    return {
      verdict: "ERROR",
      violation: null,
      detail: `HTTP 200 reported but resource state unchanged at "${input.resourceAfter}" — cannot confirm mutation`,
    };
  }

  return {
    verdict: "PASS",
    violation: null,
    detail: `Mutation denied (HTTP ${input.httpStatus}) and state unchanged at "${input.resourceAfter}"`,
  };
}
