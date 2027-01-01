import { REPORT_SCHEMA_VERSION } from "./types.js";
import type { BoundaryLabReport } from "./types.js";

function requireString(obj: Record<string, unknown>, field: string, ctx: string): void {
  if (typeof obj[field] !== "string" || obj[field] === "") {
    throw new Error(`Invalid report: ${ctx}.${field} must be a non-empty string`);
  }
}

function validateSteps(steps: unknown[]): void {
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (typeof s !== "object" || s === null) {
      throw new Error(`Invalid report: steps[${i}] must be an object`);
    }
    const r = s as Record<string, unknown>;
    requireString(r, "name", `steps[${i}]`);
    if (r["status"] !== "ok" && r["status"] !== "fail" && r["status"] !== "error" && r["status"] !== "skip") {
      throw new Error(`Invalid report: steps[${i}].status must be "ok", "fail", "error", or "skip"`);
    }
    if (r["detail"] !== undefined && typeof r["detail"] !== "string") {
      throw new Error(`Invalid report: steps[${i}].detail must be a string when present`);
    }
  }
}

function validateViolations(violations: unknown[]): void {
  for (let i = 0; i < violations.length; i++) {
    const v = violations[i];
    if (typeof v !== "object" || v === null) {
      throw new Error(`Invalid report: violations[${i}] must be an object`);
    }
    const r = v as Record<string, unknown>;
    for (const field of ["kind", "message", "severity", "evidenceId"] as const) {
      requireString(r, field, `violations[${i}]`);
    }
  }
}

function validateEvidence(evidence: unknown[]): void {
  for (let i = 0; i < evidence.length; i++) {
    const e = evidence[i];
    if (typeof e !== "object" || e === null) {
      throw new Error(`Invalid report: evidence[${i}] must be an object`);
    }
    const r = e as Record<string, unknown>;
    for (const field of ["id", "kind", "label", "value"] as const) {
      if (typeof r[field] !== "string") {
        throw new Error(`Invalid report: evidence[${i}].${field} must be a string`);
      }
    }
    requireString(r, "id", `evidence[${i}]`);
  }
}

function validateDiagnostics(diagnostics: unknown[]): void {
  for (let i = 0; i < diagnostics.length; i++) {
    const d = diagnostics[i];
    if (typeof d !== "object" || d === null) {
      throw new Error(`Invalid report: diagnostics[${i}] must be an object`);
    }
    const r = d as Record<string, unknown>;
    requireString(r, "name", `diagnostics[${i}]`);
    if (r["detail"] !== undefined && typeof r["detail"] !== "string") {
      throw new Error(`Invalid report: diagnostics[${i}].detail must be a string when present`);
    }
  }
}

/**
 * Validate that `data` is a structurally complete BoundaryLabReport at the
 * expected schema version. Throws with a clear diagnostic on any failure.
 * Validates both the presence of required fields and the types of nested items.
 */
export function validateReport(data: unknown): BoundaryLabReport {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("Invalid report: expected a JSON object");
  }
  const r = data as Record<string, unknown>;

  if (r["schemaVersion"] !== REPORT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported schema version: "${String(r["schemaVersion"] ?? "(missing)")}". ` +
        `Expected "${REPORT_SCHEMA_VERSION}".`
    );
  }

  const requiredStrings = [
    "boundaryLabVersion",
    "runId",
    "generatedAt",
    "scenarioId",
    "scenarioName",
    "variant",
    "verdict",
  ] as const;

  for (const field of requiredStrings) {
    if (typeof r[field] !== "string" || r[field] === "") {
      throw new Error(`Invalid report: field "${field}" must be a non-empty string`);
    }
  }

  const verdict = r["verdict"];
  if (verdict !== "PASS" && verdict !== "FAIL" && verdict !== "ERROR") {
    throw new Error(
      `Invalid report: verdict must be "PASS", "FAIL" or "ERROR", got "${String(verdict)}"`
    );
  }

  if (typeof r["durationMs"] !== "number") {
    throw new Error("Invalid report: field \"durationMs\" must be a number");
  }

  for (const field of ["steps", "violations", "evidence", "diagnostics"] as const) {
    if (!Array.isArray(r[field])) {
      throw new Error(`Invalid report: field "${field}" must be an array`);
    }
  }

  validateSteps(r["steps"] as unknown[]);
  validateViolations(r["violations"] as unknown[]);
  validateEvidence(r["evidence"] as unknown[]);
  validateDiagnostics(r["diagnostics"] as unknown[]);

  return data as BoundaryLabReport;
}
