import { startFixture, EXPECTED_MARKERS } from "../fixtures/server.js";
import {
  startDelayedResponseFixture,
  DR_EXPECTED_MARKERS,
} from "../fixtures/delayed-response-server.js";
import { startPermissionFixture } from "../fixtures/permission-downgrade-server.js";
import { openBrowser } from "../adapters/browser.js";
import { runAccountSwitchScenario } from "../scenarios/account-switch.js";
import { runDelayedResponseScenario } from "../scenarios/delayed-response.js";
import { runPermissionDowngradeScenario } from "../scenarios/permission-downgrade.js";
import type { ScenarioResult } from "../core/types.js";

/** Exit codes per spec: 0=PASS, 1=FAIL, 2=ERROR */
function exitCode(status: ScenarioResult["status"]): number {
  if (status === "PASS") return 0;
  if (status === "FAIL") return 1;
  return 2;
}

export async function runDemo(variant: "clean" | "leaky"): Promise<void> {
  let fixture: Awaited<ReturnType<typeof startFixture>> | undefined;
  let browserHandle: Awaited<ReturnType<typeof openBrowser>> | undefined;
  let session:
    | Awaited<ReturnType<Awaited<ReturnType<typeof openBrowser>>["newSession"]>>
    | undefined;
  let code = 2;

  try {
    fixture = await startFixture(variant);
    const baseUrl = `http://127.0.0.1:${fixture.port}`;

    browserHandle = await openBrowser({ headless: true });
    session = await browserHandle.newSession();

    const accountA = "account-a";
    const accountB = "account-b";
    const result = await runAccountSwitchScenario({
      page: session.page,
      baseUrl,
      accountA,
      accountB,
      expectedMarkerA: EXPECTED_MARKERS[accountA] as string,
      expectedMarkerB: EXPECTED_MARKERS[accountB] as string,
    });

    printResult(variant, result);
    code = exitCode(result.status);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`\nERROR: Unhandled exception during demo: ${msg}`);
    code = 2;
  } finally {
    if (session) await session.close().catch(() => undefined);
    if (browserHandle) await browserHandle.browser.close().catch(() => undefined);
    if (fixture) await fixture.close().catch(() => undefined);
  }

  process.exit(code);
}

export async function runDelayedResponseDemo(variant: "clean" | "leaky"): Promise<void> {
  let fixture: Awaited<ReturnType<typeof startDelayedResponseFixture>> | undefined;
  let browserHandle: Awaited<ReturnType<typeof openBrowser>> | undefined;
  let session:
    | Awaited<ReturnType<Awaited<ReturnType<typeof openBrowser>>["newSession"]>>
    | undefined;
  let code = 2;

  try {
    fixture = await startDelayedResponseFixture(variant);
    const baseUrl = `http://127.0.0.1:${fixture.port}`;

    browserHandle = await openBrowser({ headless: true });
    session = await browserHandle.newSession();

    const accountA = "account-a";
    const accountB = "account-b";
    const result = await runDelayedResponseScenario({
      page: session.page,
      baseUrl,
      accountA,
      accountB,
      expectedMarkerA: DR_EXPECTED_MARKERS[accountA] as string,
      expectedMarkerB: DR_EXPECTED_MARKERS[accountB] as string,
    });

    printResult(variant, result);
    code = exitCode(result.status);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`\nERROR: Unhandled exception during demo: ${msg}`);
    code = 2;
  } finally {
    if (session) await session.close().catch(() => undefined);
    if (browserHandle) await browserHandle.browser.close().catch(() => undefined);
    if (fixture) await fixture.close().catch(() => undefined);
  }

  process.exit(code);
}

export async function runPermissionDowngradeDemo(variant: "clean" | "leaky"): Promise<void> {
  let fixture: Awaited<ReturnType<typeof startPermissionFixture>> | undefined;
  let code = 2;

  try {
    fixture = await startPermissionFixture(variant);
    const baseUrl = `http://127.0.0.1:${fixture.port}`;
    const userId = "demo-user";
    const sessionCookie = await fixture.createAdminSession(userId);

    const result = await runPermissionDowngradeScenario({
      baseUrl,
      userId,
      sessionCookie,
    });

    printResult(variant, result);
    code = exitCode(result.status);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`\nERROR: Unhandled exception during demo: ${msg}`);
    code = 2;
  } finally {
    if (fixture) await fixture.close().catch(() => undefined);
  }

  process.exit(code);
}

function printResult(variant: string, result: ScenarioResult): void {
  console.log(`\nBoundaryLab Demo — variant: ${variant}`);
  console.log(`Scenario : ${result.scenarioId}`);
  console.log(`Status   : ${result.status}`);
  console.log(`Duration : ${result.durationMs}ms`);

  console.log("\nSteps:");
  for (const s of result.steps) {
    const icon = s.status === "ok" ? "✓" : s.status === "fail" ? "✗" : "!";
    const detail = s.detail != null ? `  → ${s.detail}` : "";
    console.log(`  [${icon}] ${s.name}${detail}`);
  }

  if (result.violations.length > 0) {
    console.log("\nViolations:");
    for (const v of result.violations) {
      console.log(`  [${v.severity.toUpperCase()}] ${v.kind}: ${v.message}`);
      console.log(`    evidence: ${v.evidenceId}`);
    }
  }

  if (result.evidence.length > 0) {
    console.log("\nEvidence:");
    for (const e of result.evidence) {
      console.log(`  ${e.id} (${e.kind}): ${e.label} = "${e.value}"`);
    }
  }

  console.log("\nJSON result:");
  console.log(JSON.stringify(result, null, 2));
}
