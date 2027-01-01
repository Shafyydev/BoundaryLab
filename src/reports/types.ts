export const REPORT_SCHEMA_VERSION = "1";

export interface ReportStep {
  readonly name: string;
  readonly status: "ok" | "fail" | "error" | "skip";
  readonly detail?: string | undefined;
}

export interface ReportViolation {
  readonly kind: string;
  readonly message: string;
  readonly severity: string;
  /** References an ID in the evidence array. */
  readonly evidenceId: string;
}

export interface ReportEvidence {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly value: string;
}

export interface ReportDiagnostic {
  readonly name: string;
  readonly detail?: string | undefined;
}

/**
 * Versioned, machine-readable BoundaryLab security report.
 * Safe for serialisation: no browser objects, cookies, credentials or page dumps.
 */
export interface BoundaryLabReport {
  /** Report schema version — increment on breaking changes. */
  readonly schemaVersion: string;
  /** BoundaryLab tool version that generated this report. */
  readonly boundaryLabVersion: string;
  /** Unique identifier for this run. */
  readonly runId: string;
  /** ISO 8601 UTC timestamp. */
  readonly generatedAt: string;
  readonly scenarioId: string;
  readonly scenarioName: string;
  readonly variant: string;
  readonly verdict: "PASS" | "FAIL" | "ERROR";
  readonly durationMs: number;
  /** Ordered scenario execution steps. */
  readonly steps: readonly ReportStep[];
  /** Confirmed invariant violations. */
  readonly violations: readonly ReportViolation[];
  /** Collected evidence items. */
  readonly evidence: readonly ReportEvidence[];
  /**
   * Engine-level diagnostics: variant validation, consistency checks,
   * evidence linkage errors, unhandled exceptions, and cleanup failures.
   */
  readonly diagnostics: readonly ReportDiagnostic[];
}
