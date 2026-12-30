import { describe, it, expect } from "vitest";
import type {
  ScenarioDefinition,
  ScenarioResult,
  Violation,
  StepRecord,
} from "./types.js";

describe("core types", () => {
  it("constructs a ScenarioDefinition", () => {
    const scenario: ScenarioDefinition = {
      id: "account-switch-01",
      name: "Account Switch Isolation",
      description: "Verifies no data leaks between user sessions on switch",
    };
    expect(scenario.id).toBe("account-switch-01");
    expect(scenario.name).toBe("Account Switch Isolation");
  });

  it("constructs a Violation with evidenceId", () => {
    const v: Violation = {
      kind: "data_isolation",
      message: "Previous user's data visible after account switch",
      severity: "critical",
      evidenceId: "observe-dom-leaked-marker",
    };
    expect(v.kind).toBe("data_isolation");
    expect(v.severity).toBe("critical");
    expect(v.evidenceId).toBe("observe-dom-leaked-marker");
  });

  it("constructs a PASS ScenarioResult with no violations", () => {
    const step: StepRecord = { name: "verify-isolation", status: "ok" };
    const result: ScenarioResult = {
      scenarioId: "account-switch-01",
      status: "PASS",
      steps: [step],
      violations: [],
      evidence: [],
      durationMs: 150,
    };
    expect(result.status).toBe("PASS");
    expect(result.violations).toHaveLength(0);
    expect(result.steps[0]?.status).toBe("ok");
  });

  it("constructs a FAIL ScenarioResult with violation linked to evidence", () => {
    const violation: Violation = {
      kind: "data_isolation",
      message: "Account A marker found in DOM",
      severity: "critical",
      evidenceId: "observe-dom-leaked-marker",
    };
    const result: ScenarioResult = {
      scenarioId: "account-switch-01",
      status: "FAIL",
      steps: [{ name: "observe-dom-channel", status: "fail", detail: "marker found" }],
      violations: [violation],
      evidence: [
        { id: "observe-dom-leaked-marker", kind: "dom_text", label: "leaked element", value: "PRIVATE-ALPHA-7F3E" },
      ],
      durationMs: 320,
    };
    expect(result.status).toBe("FAIL");
    const ev = result.evidence.find((e) => e.id === result.violations[0]?.evidenceId);
    expect(ev?.value).toBe("PRIVATE-ALPHA-7F3E");
  });

  it("constructs an ERROR ScenarioResult", () => {
    const result: ScenarioResult = {
      scenarioId: "account-switch-01",
      status: "ERROR",
      steps: [{ name: "baseline-marker-a", status: "error", detail: "absent" }],
      violations: [],
      evidence: [],
      durationMs: 50,
    };
    expect(result.status).toBe("ERROR");
    expect(result.violations).toHaveLength(0);
  });
});
