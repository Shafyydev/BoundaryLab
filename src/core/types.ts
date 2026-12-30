/**
 * Core domain types for BoundaryLab.
 * Shared interfaces for all subsystems.
 */

/** A named scenario definition */
export interface ScenarioDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

/** Three-state outcome for a scenario run */
export type RunStatus = "PASS" | "FAIL" | "ERROR";

/** A single executed step within a scenario */
export interface StepRecord {
  readonly name: string;
  readonly status: "ok" | "fail" | "error" | "skip";
  readonly detail?: string | undefined;
}

/** Outcome produced by running a scenario */
export interface ScenarioResult {
  readonly scenarioId: string;
  readonly status: RunStatus;
  readonly steps: readonly StepRecord[];
  readonly violations: readonly Violation[];
  readonly evidence: readonly EvidenceItem[];
  readonly durationMs: number;
}

/** A detected invariant violation linked to its confirming evidence */
export interface Violation {
  readonly kind: ViolationKind;
  readonly message: string;
  readonly severity: "critical" | "high" | "medium" | "low";
  /** ID of the EvidenceItem that confirmed this violation */
  readonly evidenceId: string;
}

export type ViolationKind =
  | "data_isolation"
  | "authorization"
  | "synchronization"
  | "stale_state";

/** Configuration for a browser adapter */
export interface AdapterConfig {
  readonly browserType: "chromium" | "firefox" | "webkit";
  readonly headless: boolean;
  readonly baseUrl: string;
}

/** Inline evidence attached to a result */
export interface EvidenceItem {
  readonly id: string;
  readonly kind: "dom_text" | "storage_snapshot" | "note";
  readonly label: string;
  readonly value: string;
}
