import { describe, it, expect } from "vitest";
import { ScenarioRegistry } from "./registry.js";
import { runScenario } from "./runner.js";
import type { ScenarioHandler } from "./types.js";
import type { ScenarioResult } from "../core/types.js";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeHandler(overrides: Partial<ScenarioHandler> & { id: string }): ScenarioHandler {
  return {
    name: "Test Scenario",
    description: "A test scenario",
    supportedVariants: ["clean"],
    async execute(_variant, _cleanup): Promise<ScenarioResult> {
      return {
        scenarioId: overrides.id,
        status: "PASS",
        steps: [{ name: "step-1", status: "ok" }],
        violations: [],
        evidence: [],
        durationMs: 0,
      };
    },
    ...overrides,
  };
}

// ─── Registry ────────────────────────────────────────────────────────────────

describe("ScenarioRegistry — registration and lookup", () => {
  it("registers a handler and retrieves it by ID", () => {
    const registry = new ScenarioRegistry();
    const handler = makeHandler({ id: "test-scenario-1" });
    registry.register(handler);
    expect(registry.lookup("test-scenario-1")).toBe(handler);
  });

  it("list() returns all registered scenarios", () => {
    const registry = new ScenarioRegistry();
    registry.register(makeHandler({ id: "s-1" }));
    registry.register(makeHandler({ id: "s-2" }));
    const ids = registry.list().map((h) => h.id);
    expect(ids).toContain("s-1");
    expect(ids).toContain("s-2");
    expect(ids).toHaveLength(2);
  });

  it("throws on duplicate ID registration", () => {
    const registry = new ScenarioRegistry();
    registry.register(makeHandler({ id: "dupe" }));
    expect(() => registry.register(makeHandler({ id: "dupe" }))).toThrow(
      "Duplicate scenario ID: dupe"
    );
  });

  it("throws on unknown ID lookup", () => {
    const registry = new ScenarioRegistry();
    expect(() => registry.lookup("does-not-exist")).toThrow("Unknown scenario: does-not-exist");
  });
});

// ─── Runner — successful execution ───────────────────────────────────────────

describe("runScenario — successful execution", () => {
  it("returns the scenario result with updated durationMs", async () => {
    const handler = makeHandler({ id: "happy-path" });
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("PASS");
    expect(result.scenarioId).toBe("happy-path");
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });
});

// ─── Runner — setup failure ───────────────────────────────────────────────────

describe("runScenario — setup failure", () => {
  it("produces ERROR when execute() throws (e.g. fixture start fails)", async () => {
    const cleanupOrder: string[] = [];
    const handler: ScenarioHandler = {
      id: "setup-fail",
      name: "Setup Fail",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, cleanup) {
        // Register first resource before failure
        cleanup.register(async () => { cleanupOrder.push("resource-1"); });
        throw new Error("fixture server failed to start");
      },
    };
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("ERROR");
    expect(result.steps[0]?.detail).toContain("fixture server failed to start");
    // Cleanup must still run
    expect(cleanupOrder).toContain("resource-1");
  });
});

// ─── Runner — execution failure ───────────────────────────────────────────────

describe("runScenario — execution failure mid-scenario", () => {
  it("produces ERROR when scenario logic throws after setup", async () => {
    const handler: ScenarioHandler = {
      id: "exec-fail",
      name: "Exec Fail",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, _cleanup) {
        throw new Error("unexpected crash");
      },
    };
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("ERROR");
  });
});

// ─── Runner — cleanup order ───────────────────────────────────────────────────

describe("runScenario — cleanup order", () => {
  it("drains cleanup stack in reverse acquisition order", async () => {
    const order: string[] = [];
    const handler: ScenarioHandler = {
      id: "cleanup-order",
      name: "Cleanup Order",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, cleanup) {
        cleanup.register(async () => { order.push("fixture"); });
        cleanup.register(async () => { order.push("browser"); });
        cleanup.register(async () => { order.push("session"); });
        return {
          scenarioId: "cleanup-order",
          status: "PASS",
          steps: [],
          violations: [],
          evidence: [],
          durationMs: 0,
        };
      },
    };
    await runScenario(handler, "clean");
    expect(order).toEqual(["session", "browser", "fixture"]);
  });

  it("runs cleanup even after partial setup failure", async () => {
    const order: string[] = [];
    const handler: ScenarioHandler = {
      id: "partial-setup",
      name: "Partial Setup",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, cleanup) {
        cleanup.register(async () => { order.push("fixture"); });
        cleanup.register(async () => { order.push("browser"); });
        // Throw before registering session cleanup
        throw new Error("browser open failed");
      },
    };
    await runScenario(handler, "clean");
    // Only resources registered before the throw should be cleaned up, in reverse
    expect(order).toEqual(["browser", "fixture"]);
  });
});

// ─── Runner — invalid evidence linkage ───────────────────────────────────────

describe("runScenario — invalid violation-to-evidence linkage", () => {
  it("produces ERROR when a violation references a missing evidence ID", async () => {
    const handler: ScenarioHandler = {
      id: "bad-linkage",
      name: "Bad Linkage",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, _cleanup): Promise<ScenarioResult> {
        return {
          scenarioId: "bad-linkage",
          status: "FAIL",
          steps: [{ name: "observe", status: "fail" }],
          violations: [
            {
              kind: "data_isolation",
              message: "leaked marker",
              severity: "critical",
              evidenceId: "missing-evidence-id",
            },
          ],
          evidence: [
            // Note: evidence ID is "some-other-id", not "missing-evidence-id"
            { id: "some-other-id", kind: "dom_text", label: "test", value: "val" },
          ],
          durationMs: 0,
        };
      },
    };
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("ERROR");
    const linkageStep = result.steps.find((s) => s.name === "evidence-linkage-check");
    expect(linkageStep).toBeDefined();
    expect(linkageStep?.detail).toContain("missing-evidence-id");
  });

  it("does NOT produce ERROR when all violations have valid evidence IDs", async () => {
    const handler: ScenarioHandler = {
      id: "good-linkage",
      name: "Good Linkage",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, _cleanup): Promise<ScenarioResult> {
        return {
          scenarioId: "good-linkage",
          status: "FAIL",
          steps: [{ name: "observe", status: "fail" }],
          violations: [
            {
              kind: "data_isolation",
              message: "leaked marker",
              severity: "critical",
              evidenceId: "ev-1",
            },
          ],
          evidence: [{ id: "ev-1", kind: "dom_text", label: "test", value: "val" }],
          durationMs: 0,
        };
      },
    };
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("FAIL");
  });
});

// ─── Custom scenario — programmatic extensibility ─────────────────────────────

describe("custom scenario — programmatic extensibility", () => {
  it("registers and executes a user-defined scenario without editing the engine", async () => {
    const registry = new ScenarioRegistry();
    let executeCalled = false;

    registry.register({
      id: "custom-noop-v1",
      name: "Custom No-Op",
      description: "A custom scenario added without modifying the engine.",
      supportedVariants: ["default"],
      async execute(variant, _cleanup): Promise<ScenarioResult> {
        executeCalled = true;
        return {
          scenarioId: "custom-noop-v1",
          status: "PASS",
          steps: [{ name: "custom-step", status: "ok", detail: `variant=${variant}` }],
          violations: [],
          evidence: [],
          durationMs: 0,
        };
      },
    });

    const handler = registry.lookup("custom-noop-v1");
    const result = await runScenario(handler, "default");

    expect(executeCalled).toBe(true);
    expect(result.status).toBe("PASS");
    expect(result.scenarioId).toBe("custom-noop-v1");
    expect(result.steps[0]?.detail).toBe("variant=default");
  });
});

// ─── Runner — variant validation ─────────────────────────────────────────────

describe("runScenario — unsupported variant", () => {
  it("returns ERROR without calling execute when variant is not in supportedVariants", async () => {
    let executeCalled = false;
    const handler: ScenarioHandler = {
      id: "variant-check-test",
      name: "Variant Check",
      description: "",
      supportedVariants: ["clean", "leaky"],
      async execute(_variant, _cleanup): Promise<ScenarioResult> {
        executeCalled = true;
        return {
          scenarioId: "variant-check-test",
          status: "PASS",
          steps: [],
          violations: [],
          evidence: [],
          durationMs: 0,
        };
      },
    };
    const result = await runScenario(handler, "unknown-variant");
    expect(result.status).toBe("ERROR");
    expect(executeCalled).toBe(false);
    expect(result.steps[0]?.detail).toContain("unknown-variant");
    expect(result.steps[0]?.detail).toContain("clean, leaky");
  });
});

// ─── Runner — cleanup failure handling ───────────────────────────────────────

describe("runScenario — cleanup failures", () => {
  it("continues all cleanups even if one fails", async () => {
    const ran: string[] = [];
    const handler: ScenarioHandler = {
      id: "cleanup-fail-continue",
      name: "Cleanup Fail Continue",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, cleanup): Promise<ScenarioResult> {
        cleanup.register(async () => { ran.push("a"); });
        cleanup.register(async () => { throw new Error("teardown failed"); });
        cleanup.register(async () => { ran.push("c"); });
        return {
          scenarioId: "cleanup-fail-continue",
          status: "PASS",
          steps: [],
          violations: [],
          evidence: [],
          durationMs: 0,
        };
      },
    };
    const result = await runScenario(handler, "clean");
    // All three cleanups must have been attempted (a and c ran, middle threw)
    expect(ran).toContain("a");
    expect(ran).toContain("c");
    expect(result.status).toBe("ERROR");
  });

  it("records cleanup failures as diagnostic steps and returns ERROR", async () => {
    const handler: ScenarioHandler = {
      id: "cleanup-diagnostic",
      name: "Cleanup Diagnostic",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, cleanup): Promise<ScenarioResult> {
        cleanup.register(async () => { throw new Error("server did not stop"); });
        return {
          scenarioId: "cleanup-diagnostic",
          status: "PASS",
          steps: [{ name: "run", status: "ok" }],
          violations: [],
          evidence: [{ id: "ev-1", kind: "note", label: "l", value: "v" }],
          durationMs: 0,
        };
      },
    };
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("ERROR");
    const failStep = result.steps.find((s) => s.name === "cleanup-failure-1");
    expect(failStep).toBeDefined();
    expect(failStep?.detail).toContain("server did not stop");
    // Previously collected evidence is preserved
    expect(result.evidence.some((e) => e.id === "ev-1")).toBe(true);
  });
});

// ─── Runner — result consistency ─────────────────────────────────────────────

describe("runScenario — result consistency enforcement", () => {
  it("converts PASS-with-violations to ERROR", async () => {
    const handler: ScenarioHandler = {
      id: "pass-with-violations",
      name: "PASS with Violations",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, _cleanup): Promise<ScenarioResult> {
        return {
          scenarioId: "pass-with-violations",
          status: "PASS",
          steps: [],
          violations: [
            { kind: "data_isolation", message: "leak", severity: "critical", evidenceId: "ev-1" },
          ],
          evidence: [{ id: "ev-1", kind: "dom_text", label: "l", value: "v" }],
          durationMs: 0,
        };
      },
    };
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("ERROR");
    const step = result.steps.find((s) => s.name === "consistency-check");
    expect(step?.detail).toContain("PASS result carries");
  });

  it("converts FAIL-without-violations to ERROR", async () => {
    const handler: ScenarioHandler = {
      id: "fail-no-violations",
      name: "FAIL No Violations",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, _cleanup): Promise<ScenarioResult> {
        return {
          scenarioId: "fail-no-violations",
          status: "FAIL",
          steps: [],
          violations: [],
          evidence: [],
          durationMs: 0,
        };
      },
    };
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("ERROR");
    const step = result.steps.find((s) => s.name === "consistency-check");
    expect(step?.detail).toContain("FAIL result has no violations");
  });

  it("converts result with ambiguous (duplicate) evidence ID to ERROR", async () => {
    const handler: ScenarioHandler = {
      id: "ambiguous-evidence",
      name: "Ambiguous Evidence",
      description: "",
      supportedVariants: ["clean"],
      async execute(_variant, _cleanup): Promise<ScenarioResult> {
        return {
          scenarioId: "ambiguous-evidence",
          status: "FAIL",
          steps: [],
          violations: [
            { kind: "data_isolation", message: "leak", severity: "critical", evidenceId: "ev-dup" },
          ],
          evidence: [
            { id: "ev-dup", kind: "dom_text", label: "first", value: "v1" },
            { id: "ev-dup", kind: "dom_text", label: "second", value: "v2" },
          ],
          durationMs: 0,
        };
      },
    };
    const result = await runScenario(handler, "clean");
    expect(result.status).toBe("ERROR");
    const step = result.steps.find((s) => s.name === "evidence-linkage-check");
    expect(step?.detail).toContain("ev-dup");
  });
});

// ─── Default registry — all three scenarios registered ───────────────────────

describe("defaultRegistry — all three existing scenarios registered", () => {
  it("lists account-switch, delayed-response, and permission-downgrade", async () => {
    const { defaultRegistry } = await import("./scenarios.js");
    const ids = defaultRegistry.list().map((h) => h.id);
    expect(ids).toContain("account-switch-isolation-v1");
    expect(ids).toContain("delayed-response-isolation-v1");
    expect(ids).toContain("permission-downgrade-v1");
  });
});
