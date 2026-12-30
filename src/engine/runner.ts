import type { ScenarioResult, StepRecord } from "../core/types.js";
import type { ScenarioHandler, CleanupStack } from "./types.js";

/**
 * Execute a scenario through the shared engine lifecycle:
 * 1. Validate the requested variant is in handler.supportedVariants — return ERROR
 *    immediately without acquiring any resources if not.
 * 2. Provide a CleanupStack — resources register their teardown immediately.
 * 3. Call handler.execute(); capture the result. If it throws, produce ERROR.
 * 4. Enforce result consistency: PASS must have no violations; FAIL requires at
 *    least one violation; every violation must reference an unambiguous evidence ID.
 * 5. Drain the CleanupStack in reverse order (always). Record any cleanup failures
 *    as diagnostic steps. Return ERROR if any cleanup failed, preserving evidence.
 * 6. Return a structured ScenarioResult with accurate durationMs.
 */
export async function runScenario(
  handler: ScenarioHandler,
  variant: string
): Promise<ScenarioResult> {
  const started = Date.now();

  // ── 1. Variant validation ────────────────────────────────────────────────────
  if (!handler.supportedVariants.includes(variant)) {
    return {
      scenarioId: handler.id,
      status: "ERROR",
      steps: [
        {
          name: "variant-check",
          status: "error",
          detail: `Unsupported variant "${variant}". Supported: ${handler.supportedVariants.join(", ")}`,
        },
      ],
      violations: [],
      evidence: [],
      durationMs: Date.now() - started,
    };
  }

  // ── 2. CleanupStack setup ────────────────────────────────────────────────────
  const cleanups: Array<() => Promise<void>> = [];
  const cleanup: CleanupStack = {
    register(fn) { cleanups.push(fn); },
  };

  // ── 3. Execute scenario ──────────────────────────────────────────────────────
  let result: ScenarioResult;

  try {
    result = await handler.execute(variant, cleanup);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    result = {
      scenarioId: handler.id,
      status: "ERROR",
      steps: [{ name: "engine-error", status: "error", detail: msg }],
      violations: [],
      evidence: [],
      durationMs: Date.now() - started,
    };
  }

  // ── 4. Result consistency validation ────────────────────────────────────────
  const consistencySteps: StepRecord[] = [];

  // PASS must not carry violations.
  if (result.status === "PASS" && result.violations.length > 0) {
    consistencySteps.push({
      name: "consistency-check",
      status: "error",
      detail: `PASS result carries ${result.violations.length} violation(s) — must be FAIL or ERROR`,
    });
  }

  // FAIL requires at least one violation.
  if (result.status === "FAIL" && result.violations.length === 0) {
    consistencySteps.push({
      name: "consistency-check",
      status: "error",
      detail: "FAIL result has no violations — must have at least one confirmed violation",
    });
  }

  // Violation → evidence linkage: each evidenceId must exist and be unambiguous.
  const evidenceCount = new Map<string, number>();
  for (const e of result.evidence) {
    evidenceCount.set(e.id, (evidenceCount.get(e.id) ?? 0) + 1);
  }
  const evidenceIds = new Set(result.evidence.map((e) => e.id));
  const badViolations = result.violations.filter(
    (v) => !evidenceIds.has(v.evidenceId) || (evidenceCount.get(v.evidenceId) ?? 0) > 1
  );
  if (badViolations.length > 0) {
    const ids = badViolations.map((v) => v.evidenceId).join(", ");
    consistencySteps.push({
      name: "evidence-linkage-check",
      status: "error",
      detail: `Violations reference unknown or ambiguous evidence IDs: ${ids}`,
    });
  }

  if (consistencySteps.length > 0) {
    result = {
      scenarioId: handler.id,
      status: "ERROR",
      steps: [...result.steps, ...consistencySteps],
      violations: result.violations,
      evidence: result.evidence,
      durationMs: Date.now() - started,
    };
  }

  // ── 5. Cleanup — always runs; failures recorded; ERROR if any failed ─────────
  const cleanupFailures: string[] = [];
  for (let i = cleanups.length - 1; i >= 0; i--) {
    try {
      await cleanups[i]?.();
    } catch (err: unknown) {
      cleanupFailures.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (cleanupFailures.length > 0) {
    const failureSteps: StepRecord[] = cleanupFailures.map((msg, i) => ({
      name: `cleanup-failure-${i + 1}`,
      status: "error" as const,
      detail: msg,
    }));
    return {
      scenarioId: handler.id,
      status: "ERROR",
      steps: [...result.steps, ...failureSteps],
      violations: result.violations,
      evidence: result.evidence,
      durationMs: Date.now() - started,
    };
  }

  return { ...result, durationMs: Date.now() - started };
}
