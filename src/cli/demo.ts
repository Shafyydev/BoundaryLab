import { defaultRegistry } from "../engine/scenarios.js";
import { runScenario } from "../engine/runner.js";
import { generateReport } from "../reports/generator.js";
import { writeReport, FileAlreadyExistsError } from "../reports/writer.js";
import type { ScenarioResult } from "../core/types.js";

export interface DemoOptions {
  readonly format?: "text" | "json" | undefined;
  readonly output?: string | undefined;
}

/** Exit codes per spec: 0=PASS, 1=FAIL, 2=ERROR */
function exitCode(status: ScenarioResult["status"]): number {
  if (status === "PASS") return 0;
  if (status === "FAIL") return 1;
  return 2;
}

async function runAndReport(
  scenarioId: string,
  variant: string,
  opts: DemoOptions
): Promise<void> {
  const handler = defaultRegistry.lookup(scenarioId);
  const result = await runScenario(handler, variant);
  const report = generateReport(result, handler.name, variant);

  if (opts.output !== undefined) {
    try {
      await writeReport(report, opts.output);
    } catch (err: unknown) {
      const msg = err instanceof FileAlreadyExistsError
        ? err.message
        : `Failed to write report: ${err instanceof Error ? err.message : String(err)}`;
      console.error(msg);
      process.exit(2);
    }
  }

  if (opts.format === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printResult(variant, result);
  }

  process.exit(exitCode(result.status));
}

export async function runDemo(variant: "clean" | "leaky", opts: DemoOptions = {}): Promise<void> {
  await runAndReport("account-switch-isolation-v1", variant, opts);
}

export async function runDelayedResponseDemo(variant: "clean" | "leaky", opts: DemoOptions = {}): Promise<void> {
  await runAndReport("delayed-response-isolation-v1", variant, opts);
}

export async function runPermissionDowngradeDemo(variant: "clean" | "leaky", opts: DemoOptions = {}): Promise<void> {
  await runAndReport("permission-downgrade-v1", variant, opts);
}

function printResult(variant: string, result: ScenarioResult): void {
  console.log(`\nBoundaryLab Demo — variant: ${variant}`);
  console.log(`Scenario : ${result.scenarioId}`);
  console.log(`Status   : ${result.status}`);
  console.log(`Duration : ${result.durationMs}ms`);

  console.log("\nSteps:");
  for (const s of result.steps) {
    const icon = s.status === "ok" ? "✓" : s.status === "fail" ? "✗" : s.status === "skip" ? "-" : "!";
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
