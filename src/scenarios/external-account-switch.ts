import type { Page } from "playwright";
import type {
  ScenarioResult,
  StepRecord,
  Violation,
  EvidenceItem,
} from "../core/types.js";
import type { ScenarioHandler } from "../engine/types.js";
import type { ExternalAppConfig } from "../config/types.js";
import { openBrowser } from "../adapters/browser.js";
import { loginToApp, logoutFromApp } from "../adapters/external-app.js";
import { enforceOrigin } from "../adapters/origin-guard.js";
import { scanVisibleTextForMarkers, readElementText } from "../observers/dom.js";
import { readLocalStorageKeys } from "../observers/storage.js";
import { verifyDataIsolation } from "../verifiers/data-isolation.js";
import { resolveCredentials } from "../config/validator.js";

export const EXTERNAL_ACCOUNT_SWITCH_SCENARIO_ID = "external-account-switch-v1";

interface RunContext {
  page: Page;
  config: ExternalAppConfig;
  credentialA: string;
  credentialB: string;
}

interface RunState {
  steps: StepRecord[];
  evidence: EvidenceItem[];
  violations: Violation[];
  markerA: string | null;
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

function makeResult(
  state: RunState,
  status: ScenarioResult["status"],
  started: number
): ScenarioResult {
  return {
    scenarioId: EXTERNAL_ACCOUNT_SWITCH_SCENARIO_ID,
    status,
    steps: state.steps,
    violations: state.violations,
    evidence: state.evidence,
    durationMs: Date.now() - started,
  };
}

function checkOriginGuard(state: RunState, guard: ReturnType<typeof enforceOrigin>): boolean {
  if (guard.blockedRequests.length === 0) return false;
  for (let i = 0; i < guard.blockedRequests.length; i++) {
    const req = guard.blockedRequests[i];
    const url = req?.url ?? "(unknown)";
    const kind = req?.kind ?? "request";
    const label = kind === "redirect"
      ? "Cross-origin redirect blocked (prevented before dispatch)"
      : kind === "navigation"
        ? "Off-origin navigation detected (secondary detection)"
        : "Off-origin request blocked (prevented before dispatch)";
    addEvidence(state, `blocked-request-${i}`, "note", label, url);
  }
  const first = guard.blockedRequests[0];
  const url = first?.url ?? "(unknown)";
  const prevented = first?.kind !== "navigation";
  step(state, "origin-guard", "error",
    `${prevented ? "Blocked" : "Detected"} off-origin ${first?.kind ?? "request"}: ${url}`);
  return true;
}

export async function runExternalAccountSwitchScenario(
  ctx: RunContext
): Promise<ScenarioResult> {
  const started = Date.now();
  const state: RunState = { steps: [], evidence: [], violations: [], markerA: null };
  const sel = ctx.config.selectors;
  const accA = ctx.config.accounts.accountA;
  const accB = ctx.config.accounts.accountB;
  const navMs = ctx.config.timeouts?.navigationMs ?? 10_000;

  // Install origin guard before any navigation — blocks requests before dispatch.
  const guard = enforceOrigin(ctx.page, ctx.config.targetBaseUrl, {
    knownExternalOrigins: ctx.config.knownExternalOrigins,
  });

  try {
    // Step 1: Navigate to login page
    await ctx.page.goto(`${ctx.config.targetBaseUrl}${ctx.config.urls.loginPath}`, { timeout: navMs });
    step(state, "navigate-to-login", "ok");

    // Step 2: Login as Account A
    const loginA = await loginToApp(ctx.page, ctx.config, accA.identity, ctx.credentialA);
    if (!loginA.success) {
      step(state, "login-account-a", "error",
        `Expected identity "${accA.identity}", got "${loginA.displayedIdentity ?? "null"}"`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "login-account-a", "ok");

    // Step 3: Confirm Account A identity
    step(state, "confirm-identity-a", "ok", accA.identity);

    // Step 4: Capture Account A private marker (positive baseline)
    const rawMarkerA = await readElementText(ctx.page, sel.privateDataDisplay);
    if (rawMarkerA == null || rawMarkerA.trim() === "") {
      step(state, "baseline-marker-a", "error", "Account A private marker absent — cannot establish baseline");
      return makeResult(state, "ERROR", started);
    }
    if (rawMarkerA !== accA.expectedPrivateMarker) {
      step(state, "baseline-marker-a", "error",
        `Expected "${accA.expectedPrivateMarker}", got "${rawMarkerA}"`);
      return makeResult(state, "ERROR", started);
    }
    state.markerA = rawMarkerA;
    addEvidence(state, "baseline-marker-a", "dom_text", "Account A private marker (baseline)", rawMarkerA);
    step(state, "baseline-marker-a", "ok", rawMarkerA);

    // Step 5: Logout Account A
    await logoutFromApp(ctx.page, ctx.config);
    step(state, "logout-account-a", "ok");

    // Step 6: Login as Account B
    const loginB = await loginToApp(ctx.page, ctx.config, accB.identity, ctx.credentialB);
    if (!loginB.success) {
      step(state, "login-account-b", "error",
        `Expected identity "${accB.identity}", got "${loginB.displayedIdentity ?? "null"}"`);
      return makeResult(state, "ERROR", started);
    }
    step(state, "login-account-b", "ok");

    // Step 7: Confirm Account B identity
    step(state, "confirm-identity-b", "ok", accB.identity);

    // Step 8: Capture Account B private marker (positive baseline)
    const rawMarkerB = await readElementText(ctx.page, sel.privateDataDisplay);
    if (rawMarkerB == null || rawMarkerB.trim() === "") {
      step(state, "baseline-marker-b", "error", "Account B private marker absent");
      return makeResult(state, "ERROR", started);
    }
    if (rawMarkerB !== accB.expectedPrivateMarker) {
      step(state, "baseline-marker-b", "error",
        `Expected "${accB.expectedPrivateMarker}", got "${rawMarkerB}"`);
      return makeResult(state, "ERROR", started);
    }
    addEvidence(state, "baseline-marker-b", "dom_text", "Account B private marker (baseline)", rawMarkerB);
    step(state, "baseline-marker-b", "ok", rawMarkerB);

    // Step 9: DOM observation — scan for Account A's marker in Account B's session
    const scope = sel.domObservationScope ?? "body";
    const domScan = await scanVisibleTextForMarkers(ctx.page, [state.markerA], scope);
    const domEvId = "observe-dom-channel";
    addEvidence(
      state,
      domEvId,
      "dom_text",
      "Visible DOM scan for Account A marker (Account B session)",
      domScan.markerFound !== null ? (domScan.snippet ?? domScan.markerFound) : "(absent)"
    );

    // Step 10: Storage observation
    const observedKeys = ctx.config.storage?.observedKeys ?? [];
    const storageChannels: { kind: "storage"; evidenceId: string; key: string; observedValue: string | null }[] = [];

    if (observedKeys.length === 0) {
      // No storage keys configured — record explicitly rather than silently skipping.
      addEvidence(
        state, "storage-observation-status", "note",
        "Storage observation",
        "NOT VERIFIED — no storage keys configured"
      );
    } else {
      const storageObs = await readLocalStorageKeys(ctx.page, observedKeys);
      for (const obs of storageObs) {
        const storeEvId = `observe-storage-${obs.key.replace(/[^a-z0-9]/gi, "-")}`;
        addEvidence(
          state,
          storeEvId,
          "storage_snapshot",
          `localStorage["${obs.key}"] (Account B session)`,
          obs.value ?? "(absent)"
        );
        storageChannels.push({
          kind: "storage",
          evidenceId: storeEvId,
          key: obs.key,
          observedValue: obs.value,
        });
      }
    }

    // Step 11: Apply data-isolation verifier
    const isoResult = verifyDataIsolation({
      forbiddenMarker: state.markerA,
      channels: [
        { kind: "dom", evidenceId: domEvId, markerFound: domScan.markerFound },
        ...storageChannels,
      ],
    });

    for (const v of isoResult.violations) {
      state.violations.push(v);
    }

    if (isoResult.violations.some((v) => v.evidenceId === domEvId)) {
      step(state, "observe-dom-channel", "fail", "Account A marker visible in DOM");
    } else {
      step(state, "observe-dom-channel", "ok", "Account A marker absent from visible DOM");
    }

    if (observedKeys.length === 0) {
      step(state, "observe-storage-channel", "skip",
        "Storage observation: NOT VERIFIED — no storage keys configured");
    } else {
      const hasStorageViolation = isoResult.violations.some((v) =>
        v.evidenceId.startsWith("observe-storage-")
      );
      if (hasStorageViolation) {
        step(state, "observe-storage-channel", "fail", "Account A marker residue in localStorage");
      } else {
        step(state, "observe-storage-channel", "ok", "No Account A marker residue in configured localStorage keys");
      }
    }

    // Check origin guard before declaring result — blocked requests invalidate the run.
    if (checkOriginGuard(state, guard)) {
      return makeResult(state, "ERROR", started);
    }

    const status = state.violations.length > 0 ? "FAIL" : "PASS";
    return makeResult(state, status, started);
  } catch (err: unknown) {
    // Check origin guard first — it explains why a navigation/step timed out.
    if (checkOriginGuard(state, guard)) {
      return makeResult(state, "ERROR", started);
    }
    const msg = err instanceof Error ? err.message : String(err);
    step(state, "unhandled-error", "error", msg);
    return makeResult(state, "ERROR", started);
  }
}

export function createExternalAccountSwitchHandler(
  config: ExternalAppConfig
): ScenarioHandler {
  return {
    id: EXTERNAL_ACCOUNT_SWITCH_SCENARIO_ID,
    name: "External Account Switch Isolation",
    description:
      "Verifies data isolation during account transitions in an external application.",
    supportedVariants: ["default"],
    async execute(_variant: string, cleanup: import("../engine/types.js").CleanupStack): Promise<ScenarioResult> {
      const { credA, credB } = resolveCredentials(config);

      const browserHandle = await openBrowser({ headless: true });
      cleanup.register(() => browserHandle.browser.close());

      const session = await browserHandle.newSession();
      cleanup.register(() => session.close());

      return runExternalAccountSwitchScenario({
        page: session.page,
        config,
        credentialA: credA,
        credentialB: credB,
      });
    },
  };
}
