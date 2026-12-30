import type { Page } from "playwright";
import type {
  ScenarioResult,
  StepRecord,
  Violation,
  EvidenceItem,
} from "../core/types.js";
import { LS_KEY_PREV } from "../fixtures/server.js";

export const ACCOUNT_SWITCH_SCENARIO_ID = "account-switch-isolation-v1";

interface AccountSwitchContext {
  page: Page;
  baseUrl: string;
  accountA: string;
  accountB: string;
  /** Known expected private marker for accountA — used for positive baseline assertion */
  expectedMarkerA: string;
  /** Known expected private marker for accountB — used for positive baseline assertion */
  expectedMarkerB: string;
}

interface RunState {
  steps: StepRecord[];
  evidence: EvidenceItem[];
  violations: Violation[];
  markerA: string | null;
  markerB: string | null;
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

/** Read the text content of a specific element, returning null if absent. */
async function readText(page: Page, selector: string): Promise<string | null> {
  const el = page.locator(selector);
  if ((await el.count()) === 0) return null;
  return el.textContent();
}

/** Fill the login form and submit; returns false if page shows non-logged-in state. */
async function login(page: Page, account: string): Promise<boolean> {
  await page.fill("#account-input", account);
  await page.click("#login-btn");
  await page.waitForURL((u) => u.pathname !== "/login", { timeout: 5000 });
  const status = await readText(page, "#status");
  return status === "logged-in";
}

/** Click logout and wait for the browser to navigate back to /. */
async function logout(page: Page): Promise<boolean> {
  await page.click("#logout-btn");
  // Logout handler returns JS that calls window.location.href='/'
  await page.waitForURL((u) => u.pathname === "/", { timeout: 5000 });
  const status = await readText(page, "#status");
  return status === "logged-out";
}

export async function runAccountSwitchScenario(
  ctx: AccountSwitchContext
): Promise<ScenarioResult> {
  const started = Date.now();
  const state: RunState = {
    steps: [],
    evidence: [],
    violations: [],
    markerA: null,
    markerB: null,
  };

  try {
    // Step 1: Navigate and confirm initial logged-out state
    await ctx.page.goto(ctx.baseUrl, { timeout: 10_000 });
    const initialStatus = await readText(ctx.page, "#status");
    if (initialStatus !== "logged-out") {
      step(state, "navigate-to-fixture", "error", `Expected logged-out, got: ${initialStatus ?? "null"}`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "navigate-to-fixture", "ok");

    // Step 2: Login as Account A
    if (!(await login(ctx.page, ctx.accountA))) {
      step(state, "login-account-a", "error", "Login did not reach logged-in state");
      return makeResult(state, "ERROR", started);
    }
    step(state, "login-account-a", "ok");

    // Step 3: Confirm Account A identity
    const displayedAccountA = await readText(ctx.page, "#account-name");
    if (displayedAccountA !== ctx.accountA) {
      step(state, "confirm-identity-a", "error", `Expected ${ctx.accountA}, got: ${displayedAccountA ?? "null"}`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "confirm-identity-a", "ok");

    // Step 4: Capture and assert Account A's private marker (positive baseline)
    state.markerA = await readText(ctx.page, "#private-marker");
    if (state.markerA == null || state.markerA.trim() === "") {
      step(state, "baseline-marker-a", "error", "Account A private marker absent — cannot establish baseline");
      return makeResult(state, "ERROR", started);
    }
    if (state.markerA !== ctx.expectedMarkerA) {
      step(state, "baseline-marker-a", "error",
        `Expected "${ctx.expectedMarkerA}", got "${state.markerA}"`);
      return makeResult(state, "ERROR", started);
    }
    addEvidence(state, "baseline-marker-a", "dom_text", "Account A private marker (baseline)", state.markerA);
    step(state, "baseline-marker-a", "ok", state.markerA);

    // Step 5: Logout Account A
    if (!(await logout(ctx.page))) {
      step(state, "logout-account-a", "error", "Logout did not reach logged-out state");
      return makeResult(state, "ERROR", started);
    }
    step(state, "logout-account-a", "ok");

    // Step 6: Login as Account B
    if (!(await login(ctx.page, ctx.accountB))) {
      step(state, "login-account-b", "error", "Login did not reach logged-in state");
      return makeResult(state, "ERROR", started);
    }
    step(state, "login-account-b", "ok");

    // Step 7: Confirm Account B identity
    const displayedAccountB = await readText(ctx.page, "#account-name");
    if (displayedAccountB !== ctx.accountB) {
      step(state, "confirm-identity-b", "error", `Expected ${ctx.accountB}, got: ${displayedAccountB ?? "null"}`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "confirm-identity-b", "ok");

    // Step 8: Capture and assert Account B's private marker (positive baseline)
    state.markerB = await readText(ctx.page, "#private-marker");
    if (state.markerB == null || state.markerB.trim() === "") {
      step(state, "baseline-marker-b", "error", "Account B private marker absent");
      return makeResult(state, "ERROR", started);
    }
    if (state.markerB !== ctx.expectedMarkerB) {
      step(state, "baseline-marker-b", "error",
        `Expected "${ctx.expectedMarkerB}", got "${state.markerB}"`);
      return makeResult(state, "ERROR", started);
    }
    addEvidence(state, "baseline-marker-b", "dom_text", "Account B private marker (baseline)", state.markerB);
    step(state, "baseline-marker-b", "ok", state.markerB);

    // Step 9: Observe DOM channel — check for leaked marker rendered in visible elements
    const leakedDomText = await readText(ctx.page, "#leaked-marker");
    const domEvId = "observe-dom-leaked-marker";
    addEvidence(
      state,
      domEvId,
      "dom_text",
      `#leaked-marker element text (Account B session)`,
      leakedDomText ?? "(absent)"
    );

    if (leakedDomText === state.markerA) {
      state.violations.push({
        kind: "data_isolation",
        message: `Account A marker "${state.markerA}" rendered in Account B DOM via #leaked-marker`,
        severity: "critical",
        evidenceId: domEvId,
      });
      step(state, "observe-dom-channel", "fail", "Account A marker visible in DOM");
    } else {
      step(state, "observe-dom-channel", "ok", "#leaked-marker absent or does not contain Account A marker");
    }

    // Step 10: Observe storage channel — read the declared localStorage key
    const storageValue = await ctx.page.evaluate(
      (key: string) => localStorage.getItem(key),
      LS_KEY_PREV
    );
    const storeEvId = "observe-storage-prev-marker";
    addEvidence(
      state,
      storeEvId,
      "storage_snapshot",
      `localStorage["${LS_KEY_PREV}"] (Account B session)`,
      storageValue ?? "(absent)"
    );

    if (storageValue === state.markerA) {
      state.violations.push({
        kind: "data_isolation",
        message: `Account A marker "${state.markerA}" found in localStorage["${LS_KEY_PREV}"] in Account B session`,
        severity: "critical",
        evidenceId: storeEvId,
      });
      step(state, "observe-storage-channel", "fail", "Account A marker residue in localStorage");
    } else {
      step(state, "observe-storage-channel", "ok", "No Account A marker residue in localStorage");
    }

    const status = state.violations.length > 0 ? "FAIL" : "PASS";
    return makeResult(state, status, started);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    step(state, "unhandled-error", "error", msg);
    return makeResult(state, "ERROR", started);
  }
}

function makeResult(
  state: RunState,
  status: ScenarioResult["status"],
  started: number
): ScenarioResult {
  return {
    scenarioId: ACCOUNT_SWITCH_SCENARIO_ID,
    status,
    steps: state.steps,
    violations: state.violations,
    evidence: state.evidence,
    durationMs: Date.now() - started,
  };
}
