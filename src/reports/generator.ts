import { randomUUID } from "crypto";
import { VERSION } from "../core/version.js";
import type { ScenarioResult } from "../core/types.js";
import { REPORT_SCHEMA_VERSION } from "./types.js";
import type { BoundaryLabReport, ReportStep, ReportDiagnostic } from "./types.js";

/** Step names added by the engine runner, not scenario logic. */
const ENGINE_STEP_NAMES = new Set([
  "engine-error",
  "variant-check",
  "consistency-check",
  "evidence-linkage-check",
]);

function isEngineDiagnostic(name: string): boolean {
  return ENGINE_STEP_NAMES.has(name) || /^cleanup-failure-\d+$/.test(name);
}

/**
 * Generate a versioned, serialisable BoundaryLabReport from a scenario result.
 * Pure function — no I/O, no browser objects.
 */
export function generateReport(
  result: ScenarioResult,
  scenarioName: string,
  variant: string
): BoundaryLabReport {
  const scenarioSteps: ReportStep[] = [];
  const diagnostics: ReportDiagnostic[] = [];

  for (const s of result.steps) {
    if (isEngineDiagnostic(s.name)) {
      const d: ReportDiagnostic =
        s.detail !== undefined ? { name: s.name, detail: s.detail } : { name: s.name };
      diagnostics.push(d);
    } else {
      const step: ReportStep =
        s.detail !== undefined
          ? { name: s.name, status: s.status, detail: s.detail }
          : { name: s.name, status: s.status };
      scenarioSteps.push(step);
    }
  }

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    boundaryLabVersion: VERSION,
    runId: randomUUID(),
    generatedAt: new Date().toISOString(),
    scenarioId: result.scenarioId,
    scenarioName,
    variant,
    verdict: result.status,
    durationMs: result.durationMs,
    steps: scenarioSteps,
    violations: result.violations.map((v) => ({
      kind: v.kind,
      message: v.message,
      severity: v.severity,
      evidenceId: v.evidenceId,
    })),
    evidence: result.evidence.map((e) => ({
      id: e.id,
      kind: e.kind,
      label: e.label,
      value: e.value,
    })),
    diagnostics,
  };
}
