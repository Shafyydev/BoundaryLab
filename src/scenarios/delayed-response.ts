import type { Page } from "playwright";
import type {
  ScenarioResult,
  StepRecord,
  Violation,
  EvidenceItem,
} from "../core/types.js";
import { interceptAndHold } from "../faults/network.js";
import { DR_PRIVATE_API_PATH } from "../fixtures/delayed-response-server.js";

export const DELAYED_RESPONSE_SCENARIO_ID = "delayed-response-isolation-v1";

export interface DelayedResponseContext {
  page: Page;
  baseUrl: string;
  accountA: string;
  accountB: string;
  expectedMarkerA: string;
  expectedMarkerB: string;
  /**
   * URL pattern for the interceptor. Defaults to baseUrl + DR_PRIVATE_API_PATH.
   * Override in tests to simulate fault synchronization failure.
   */
  interceptUrl?: string | RegExp | undefined;
  /** Timeout for the fault injector to capture the response. Default: 10s. */
  captureTimeoutMs?: number | undefined;
}

interface RunState {
  steps: StepRecord[];
  evidence: EvidenceItem[];
  violations: Violation[];
}

function step(
  state: RunState,
  name: string,
  status: StepRecord["status"],
  detail?: string
): void {
  state.steps.push({ name, status, detail });
}

function addEvidence(
  state: RunState,
  id: string,
  kind: EvidenceItem["kind"],
  label: string,
  value: string
): void {
  state.evidence.push({ id, kind, label, value });
}

/** Read the text content of an element, returning null if absent. */
async function readText(page: Page, selector: string): Promise<string | null> {
  const el = page.locator(selector);
  if ((await el.count()) === 0) return null;
  return el.textContent();
}

/** Call window.switchAccount(account) in the browser and wait for DOM to update. */
async function switchAccount(page: Page, account: string): Promise<void> {
  await page.evaluate((acc: string) => {
    const w = globalThis as unknown as { switchAccount(a: string): Promise<void> };
    return w.switchAccount(acc);
  }, account);
}

function makeResult(
  state: RunState,
  status: ScenarioResult["status"],
  started: number
): ScenarioResult {
  return {
    scenarioId: DELAYED_RESPONSE_SCENARIO_ID,
    status,
    steps: state.steps,
    violations: state.violations,
    evidence: state.evidence,
    durationMs: Date.now() - started,
  };
}

export async function runDelayedResponseScenario(
  ctx: DelayedResponseContext
): Promise<ScenarioResult> {
  const started = Date.now();
  const state: RunState = { steps: [], evidence: [], violations: [] };
  const interceptUrl =
    ctx.interceptUrl ?? `${ctx.baseUrl}${DR_PRIVATE_API_PATH}`;
  const captureTimeoutMs = ctx.captureTimeoutMs ?? 10_000;

  let interceptor: Awaited<ReturnType<typeof interceptAndHold>> | undefined;

  try {
    // Step 1: Load SPA fixture
    await ctx.page.goto(ctx.baseUrl, { timeout: 10_000 });
    const initialAccount = await readText(ctx.page, "#account-name");
    if (initialAccount !== "(none)") {
      step(state, "navigate-to-fixture", "error", `Expected (none), got: ${initialAccount ?? "null"}`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "navigate-to-fixture", "ok");

    // Step 2: Install fault interceptor before triggering the fetch
    interceptor = await interceptAndHold(ctx.page, interceptUrl, captureTimeoutMs);
    step(state, "install-interceptor", "ok", `Pattern: ${interceptUrl.toString()}`);

    // Step 3: Switch to Account A (same-document AJAX, no navigation)
    await switchAccount(ctx.page, ctx.accountA);
    const accountADisplay = await readText(ctx.page, "#account-name");
    if (accountADisplay !== ctx.accountA) {
      step(state, "switch-to-account-a", "error", `Expected ${ctx.accountA}, got: ${accountADisplay ?? "null"}`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "switch-to-account-a", "ok");

    // Step 4: Confirm Account A's private marker (positive baseline)
    const sessionMarkerA = await readText(ctx.page, "#session-marker");
    if (sessionMarkerA !== ctx.expectedMarkerA) {
      step(state, "baseline-account-a", "error",
        `Expected "${ctx.expectedMarkerA}", got "${sessionMarkerA ?? "null"}"`);
      return makeResult(state, "ERROR", started);
    }
    addEvidence(state, "baseline-account-a", "dom_text",
      "Account A session marker (baseline)", sessionMarkerA);
    step(state, "baseline-account-a", "ok", sessionMarkerA);

    // Step 5: Initiate Account A's private-data request (do NOT await — it blocks until released)
    void ctx.page.evaluate(() => {
      const w = globalThis as unknown as { loadPrivateData(): Promise<void> };
      return w.loadPrivateData();
    });

    // Step 6: Wait for the fault injector to capture the response
    // Any timeout or network error here → ERROR (fault synchronization failure)
    try {
      await interceptor.captured;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      step(state, "hold-response", "error", `Fault synchronization failure: ${msg}`);
      addEvidence(state, "fault-sync-failure", "note",
        "Fault synchronization outcome", `ERROR: ${msg}`);
      return makeResult(state, "ERROR", started);
    }

    addEvidence(state, "request-initiated", "note",
      "Account A GET /api/private request status", "initiated and response held");
    addEvidence(state, "response-held", "note",
      "Event ordering checkpoint", "Response held — Account B not yet active");
    step(state, "hold-response", "ok", "Account A response captured and held");

    // Step 7: Switch to Account B while Account A's response is held
    await switchAccount(ctx.page, ctx.accountB);
    const accountBDisplay = await readText(ctx.page, "#account-name");
    if (accountBDisplay !== ctx.accountB) {
      step(state, "switch-to-account-b", "error", `Expected ${ctx.accountB}, got: ${accountBDisplay ?? "null"}`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "switch-to-account-b", "ok");

    // Step 8: Confirm Account B's private marker (positive baseline — BEFORE release)
    const sessionMarkerB = await readText(ctx.page, "#session-marker");
    if (sessionMarkerB !== ctx.expectedMarkerB) {
      step(state, "baseline-account-b", "error",
        `Expected "${ctx.expectedMarkerB}", got "${sessionMarkerB ?? "null"}"`);
      return makeResult(state, "ERROR", started);
    }
    addEvidence(state, "baseline-account-b", "dom_text",
      "Account B session marker (confirmed before release)", sessionMarkerB);
    step(state, "baseline-account-b", "ok", sessionMarkerB);

    // Record that Account B was confirmed BEFORE release (proves ordering)
    addEvidence(state, "account-b-before-release", "note",
      "Event ordering checkpoint", "Account B identity confirmed — Account A response not yet released");

    // Step 9: Release Account A's held response
    await interceptor.release();
    addEvidence(state, "response-released", "note",
      "Event ordering checkpoint", "Account A held response released to browser");
    step(state, "release-response", "ok");

    // Step 10: Wait for the page to finish processing the response
    const containerLocator = ctx.page.locator("#request-container");
    try {
      await containerLocator.waitFor({ state: "attached", timeout: 5_000 });
      await ctx.page.waitForFunction(
        "['applied','discarded','error'].includes(document.getElementById('request-container')?.dataset?.state)",
        { timeout: 5_000 }
      );
    } catch {
      step(state, "confirm-processing", "error", "Timed out waiting for response processing");
      return makeResult(state, "ERROR", started);
    }

    // Step 11: Observe state after processing
    const requestState = (await containerLocator.getAttribute("data-state")) ?? "unknown";
    const privateDataText = await readText(ctx.page, "#private-data");

    addEvidence(state, "processing-state", "dom_text",
      "request-container data-state after release",
      requestState);
    addEvidence(state, "private-data-after-release", "dom_text",
      "#private-data content after release",
      privateDataText ?? "(absent)");

    step(state, "confirm-processing", "ok", `state=${requestState}`);

    // Step 12: Verify isolation — Account A's marker must not be present in Account B's data
    if (requestState === "applied" && privateDataText === ctx.expectedMarkerA) {
      const evId = "private-data-after-release";
      state.violations.push({
        kind: "data_isolation",
        message: `Account A marker "${ctx.expectedMarkerA}" applied to Account B session via stale response`,
        severity: "critical",
        evidenceId: evId,
      });
      step(state, "verify-isolation", "fail",
        `Account A marker applied to Account B view after stale response`);
      return makeResult(state, "FAIL", started);
    }

    step(state, "verify-isolation", "ok",
      requestState === "discarded"
        ? "Stale response discarded by application"
        : "Account A marker not found in Account B data");
    return makeResult(state, "PASS", started);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    step(state, "unhandled-error", "error", msg);
    return makeResult(state, "ERROR", started);
  } finally {
    if (interceptor) await interceptor.uninstall().catch(() => undefined);
  }
}
