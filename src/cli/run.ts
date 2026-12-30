import { validateConfig, resolveCredentials } from "../config/validator.js";
import { createExternalAccountSwitchHandler } from "../scenarios/external-account-switch.js";
import { runScenario } from "../engine/runner.js";
import { generateReport } from "../reports/generator.js";
import { writeReport, FileAlreadyExistsError } from "../reports/writer.js";
import type { ScenarioResult } from "../core/types.js";

function exitCode(status: ScenarioResult["status"]): number {
  if (status === "PASS") return 0;
  if (status === "FAIL") return 1;
  return 2;
}

export async function runFromConfig(
  configPath: string,
  opts: { format?: "text" | "json"; output?: string } = {}
): Promise<void> {
  const { readFile } = await import("fs/promises");

  let raw: string;
  try {
    raw = await readFile(configPath, "utf-8");
  } catch (err: unknown) {
    console.error(
      `Failed to read config: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(2);
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err: unknown) {
    console.error(
      `Invalid JSON in config: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(2);
  }

  let config;
  try {
    config = validateConfig(data);
  } catch (err: unknown) {
    console.error(
      `Config validation failed: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(2);
  }

  try {
    resolveCredentials(config);
  } catch (err: unknown) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(2);
  }

  const handler = createExternalAccountSwitchHandler(config);
  const result = await runScenario(handler, "default");
  const report = generateReport(result, handler.name, "external");

  if (opts.output !== undefined) {
    try {
      await writeReport(report, opts.output);
    } catch (err: unknown) {
      const msg =
        err instanceof FileAlreadyExistsError
          ? err.message
          : `Failed to write report: ${err instanceof Error ? err.message : String(err)}`;
      console.error(msg);
      process.exit(2);
    }
  }

  if (opts.format === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`\nBoundaryLab Run — ${config.targetBaseUrl}`);
    console.log(`Scenario : ${result.scenarioId}`);
    console.log(`Status   : ${result.status}`);
    console.log(`Duration : ${result.durationMs}ms`);
    console.log("\nSteps:");
    for (const s of result.steps) {
      const icon = s.status === "ok" ? "✓" : s.status === "fail" ? "✗" : s.status === "skip" ? "-" : "!";
      const detail = s.detail !== undefined ? `  → ${s.detail}` : "";
      console.log(`  [${icon}] ${s.name}${detail}`);
    }
    if (result.violations.length > 0) {
      console.log("\nViolations:");
      for (const v of result.violations) {
        console.log(`  [${v.severity.toUpperCase()}] ${v.kind}: ${v.message}`);
        console.log(`    evidence: ${v.evidenceId}`);
      }
    }
    if (result.violations.length === 0 && result.status === "PASS") {
      console.log("\n✓ No isolation violations detected.");
    }
  }

  process.exit(exitCode(result.status));
}
