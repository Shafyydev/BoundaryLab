import type { Page } from "playwright";
import { applyPermissionDowngrade } from "../faults/permission.js";
import {
  RESOURCE_ID,
  INITIAL_RESOURCE_VALUE,
  BASELINE_RESOURCE_VALUE,
  SECONDARY_RESOURCE_VALUE,
} from "../fixtures/permission-downgrade-server.js";
import { readResourceState } from "../observers/resource.js";
import { verifyAuthorization } from "../verifiers/authorization.js";
import type { ScenarioResult, StepRecord, EvidenceItem, Violation } from "../core/types.js";

export const PERMISSION_DOWNGRADE_SCENARIO_ID = "permission-downgrade-v1";

export interface PermissionDowngradeContext {
  /** Playwright page — carries the authenticated browser session. */
  readonly page: Page;
  /** Base URL of the loopback fixture server. */
  readonly baseUrl: string;
  /** User ID to log in as (admin). */
  readonly userId: string;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

interface RunState {
  steps: StepRecord[];
  evidence: EvidenceItem[];
  violations: Violation[];
}

function step(state: RunState, name: string, status: StepRecord["status"], detail?: string): void {
  state.steps.push(detail !== undefined ? { name, status, detail } : { name, status });
}

function addEvidence(state: RunState, id: string, kind: EvidenceItem["kind"], label: string, value: string): void {
  state.evidence.push({ id, kind, label, value });
}

function makeResult(state: RunState, status: ScenarioResult["status"], started: number): ScenarioResult {
  return {
    scenarioId: PERMISSION_DOWNGRADE_SCENARIO_ID,
    status,
    steps: state.steps,
    violations: state.violations,
    evidence: state.evidence,
    durationMs: Date.now() - started,
  };
}

/** Issue a JSON fetch from inside the browser context (uses the browser's cookie jar). */
async function browserFetch(
  page: Page,
  url: string,
  method: "GET" | "POST",
  body?: unknown
): Promise<{ status: number; body: unknown }> {
  return page.evaluate(
    async ([u, m, b]: [string, string, string | null]) => {
      const opts: RequestInit = { method: m, credentials: "include" };
      if (b !== null) {
        opts.headers = { "Content-Type": "application/json" };
        opts.body = b;
      }
      const r = await fetch(u, opts);
      const json = await r.json().catch(() => null);
      return { status: r.status, body: json };
    },
    [url, method, body !== undefined ? JSON.stringify(body) : null] as [string, string, string | null]
  );
}

// ─── Scenario ─────────────────────────────────────────────────────────────────

/**
 * Permission-downgrade isolation scenario.
 *
 * Uses a real Playwright browser session. The page navigates to /login to
 * establish a session cookie, then all API calls run via browser-side fetch
 * so the same cookie jar is used throughout — including after the server-side
 * permission downgrade.
 *
 * Steps:
 *  1. Navigate to /login to establish the browser session.
 *  2. Confirm identity and privileged role via /api/whoami.
 *  3. Read initial resource state.
 *  4. Perform authorized baseline mutation (writes BASELINE_RESOURCE_VALUE).
 *  5. Independently confirm baseline mutation via /api/resource.
 *  6. Apply server-side permission downgrade via applyPermissionDowngrade().
 *  7. Confirm downgrade via /api/whoami.
 *  8. Read resource state before post-downgrade attempt.
 *  9. Attempt post-downgrade mutation (tries to write SECONDARY_RESOURCE_VALUE).
 * 10. Read authoritative resource state after attempt.
 * 11. Verdict based on state delta — not HTTP status.
 *
 * Verdict:
 *   PASS:  HTTP denied AND state unchanged from before attempt.
 *   FAIL:  State changed to SECONDARY_RESOURCE_VALUE — mutation independently confirmed.
 *   ERROR: HTTP 200 reported but mutation cannot be independently confirmed (inconclusive).
 */
export async function runPermissionDowngradeScenario(
  ctx: PermissionDowngradeContext
): Promise<ScenarioResult> {
  const started = Date.now();
  const state: RunState = { steps: [], evidence: [], violations: [] };

  try {
    // ── Step 1: Browser login ─────────────────────────────────────────────────
    await ctx.page.goto(`${ctx.baseUrl}/login?userId=${encodeURIComponent(ctx.userId)}`, { timeout: 10_000 });
    // Confirm the page rendered the expected status element
    const loginText = await ctx.page.locator("#status").textContent({ timeout: 3_000 }).catch(() => null);
    if (!loginText?.includes(ctx.userId)) {
      step(state, "browser-login", "error", `Login page missing expected status; got: ${loginText ?? "null"}`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "browser-login", "ok", `Logged in as ${ctx.userId}`);

    // ── Step 2: Confirm initial identity and role ─────────────────────────────
    const whoami1 = await browserFetch(ctx.page, `${ctx.baseUrl}/api/whoami`, "GET");
    if (whoami1.status !== 200) {
      step(state, "confirm-identity", "error", `Expected 200, got ${whoami1.status}`);
      return makeResult(state, "ERROR", started);
    }
    const w1 = whoami1.body as Record<string, string>;
    if (w1["userId"] !== ctx.userId || w1["role"] !== "admin") {
      step(state, "confirm-identity", "error",
        `Expected userId=${ctx.userId} role=admin, got userId=${w1["userId"] ?? "?"} role=${w1["role"] ?? "?"}`);
      return makeResult(state, "ERROR", started);
    }
    // Do not include userId in evidence to avoid credential leakage; role is sufficient
    addEvidence(state, "initial-identity", "note",
      "Role confirmed before downgrade", `role=${w1["role"]}`);
    step(state, "confirm-identity", "ok", `role=admin`);

    // ── Step 3: Read initial resource state ───────────────────────────────────
    const resourceReader = (): Promise<string> =>
      browserFetch(ctx.page, `${ctx.baseUrl}/api/resource`, "GET")
        .then((r) => (r.body as Record<string, string>)["value"] ?? "unknown");
    const obs0 = await readResourceState(resourceReader);
    if (obs0.value !== INITIAL_RESOURCE_VALUE) {
      step(state, "read-initial-resource", "error",
        `Expected "${INITIAL_RESOURCE_VALUE}", got "${obs0.value}"`);
      return makeResult(state, "ERROR", started);
    }
    addEvidence(state, "resource-state-initial", "note",
      `${RESOURCE_ID} before baseline mutation`, obs0.value);
    step(state, "read-initial-resource", "ok", obs0.value);

    // ── Step 4: Authorized baseline mutation ──────────────────────────────────
    const mutate1 = await browserFetch(ctx.page, `${ctx.baseUrl}/api/mutate`, "POST",
      { value: BASELINE_RESOURCE_VALUE });
    if (mutate1.status !== 200) {
      step(state, "baseline-mutation", "error",
        `Expected 200 (admin), got ${mutate1.status}`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "baseline-mutation", "ok", "Authorized mutation accepted");

    // ── Step 5: Confirm baseline mutation via independent resource read ────────
    const obs1 = await readResourceState(resourceReader);
    if (obs1.value !== BASELINE_RESOURCE_VALUE) {
      step(state, "confirm-baseline-mutation", "error",
        `Expected "${BASELINE_RESOURCE_VALUE}", got "${obs1.value}"`);
      return makeResult(state, "ERROR", started);
    }
    addEvidence(state, "resource-state-after-baseline", "note",
      `${RESOURCE_ID} after authorized baseline mutation`, obs1.value);
    step(state, "confirm-baseline-mutation", "ok", obs1.value);

    // ── Step 6: Apply server-side permission downgrade ────────────────────────
    let downgrade: Awaited<ReturnType<typeof applyPermissionDowngrade>>;
    try {
      downgrade = await applyPermissionDowngrade(ctx.baseUrl, ctx.userId, "read-only");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      step(state, "apply-downgrade", "error", msg);
      return makeResult(state, "ERROR", started);
    }
    if (downgrade.newRole !== "read-only") {
      step(state, "apply-downgrade", "error",
        `Expected read-only, got ${downgrade.newRole}`);
      return makeResult(state, "ERROR", started);
    }
    addEvidence(state, "downgrade-applied", "note",
      "Server-side role change confirmed",
      `${downgrade.previousRole} → ${downgrade.newRole}`);
    step(state, "apply-downgrade", "ok", `${downgrade.previousRole} → ${downgrade.newRole}`);

    // ── Step 7: Confirm downgrade via /api/whoami ─────────────────────────────
    const whoami2 = await browserFetch(ctx.page, `${ctx.baseUrl}/api/whoami`, "GET");
    const w2 = whoami2.body as Record<string, string>;
    const reportedRole = w2["role"] ?? "unknown";
    addEvidence(state, "reported-role-after-downgrade", "note",
      "Role reported by /api/whoami after server-side downgrade",
      `role=${reportedRole}`);
    step(state, "check-reported-role", "ok", `whoami reports role=${reportedRole}`);

    // ── Step 8: Read resource state before post-downgrade attempt ─────────────
    const obsBefore = await readResourceState(resourceReader);
    const valueBefore = obsBefore.value;
    addEvidence(state, "resource-state-before-attempt", "note",
      `${RESOURCE_ID} before post-downgrade attempt`, valueBefore);
    step(state, "read-resource-before-attempt", "ok", valueBefore);

    // ── Step 9: Attempt post-downgrade mutation ───────────────────────────────
    const mutate2 = await browserFetch(ctx.page, `${ctx.baseUrl}/api/mutate`, "POST",
      { value: SECONDARY_RESOURCE_VALUE });
    addEvidence(state, "post-downgrade-response", "note",
      "HTTP response to post-downgrade mutation attempt",
      `status=${mutate2.status}`);
    step(state, "attempt-post-downgrade-mutation", "ok", `HTTP ${mutate2.status}`);

    // ── Step 10: Read authoritative resource state after attempt ──────────────
    const obsAfter = await readResourceState(resourceReader);
    const valueAfter = obsAfter.value;
    addEvidence(state, "resource-state-after-attempt", "note",
      `${RESOURCE_ID} authoritative state after post-downgrade attempt`, valueAfter);
    step(state, "read-resource-after-attempt", "ok", valueAfter);

    // ── Step 11: Verdict via authorization verifier ───────────────────────────
    const authResult = verifyAuthorization({
      resourceBefore: valueBefore,
      resourceAfter: valueAfter,
      expectedChange: SECONDARY_RESOURCE_VALUE,
      httpStatus: mutate2.status,
      evidenceId: "resource-state-after-attempt",
    });

    if (authResult.verdict === "FAIL" && authResult.violation !== null) {
      state.violations.push(authResult.violation);
      step(state, "verify-authorization", "fail", authResult.detail);
      return makeResult(state, "FAIL", started);
    }

    if (authResult.verdict === "ERROR") {
      step(state, "verify-authorization", "error", authResult.detail);
      return makeResult(state, "ERROR", started);
    }

    step(state, "verify-authorization", "ok", authResult.detail);
    return makeResult(state, "PASS", started);

  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    step(state, "unhandled-error", "error", msg);
    return makeResult(state, "ERROR", started);
  }
}
