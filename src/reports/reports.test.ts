import { describe, it, expect, afterEach } from "vitest";
import { rm, writeFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { generateReport } from "./generator.js";
import { renderHtml } from "./html-renderer.js";
import { validateReport } from "./validator.js";
import { writeReport, writeHtmlReport, FileAlreadyExistsError } from "./writer.js";
import { REPORT_SCHEMA_VERSION } from "./types.js";
import { VERSION } from "../core/version.js";
import type { ScenarioResult } from "../core/types.js";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeResult(overrides: Partial<ScenarioResult> = {}): ScenarioResult {
  return {
    scenarioId: "test-scenario-v1",
    status: "PASS",
    steps: [{ name: "step-1", status: "ok" }],
    violations: [],
    evidence: [],
    durationMs: 42,
    ...overrides,
  };
}

const SCENARIO_NAME = "Test Scenario";
const VARIANT = "clean";

// ─── Generator — PASS report ──────────────────────────────────────────────────

describe("generateReport — PASS result", () => {
  it("produces correct schema version and BoundaryLab version", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    expect(report.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(report.boundaryLabVersion).toBe(VERSION);
  });

  it("includes a unique non-empty runId", () => {
    const r1 = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const r2 = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    expect(r1.runId).toMatch(/^[0-9a-f-]{36}$/);
    expect(r1.runId).not.toBe(r2.runId);
  });

  it("includes a parseable UTC generatedAt timestamp", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    expect(() => new Date(report.generatedAt)).not.toThrow();
    expect(report.generatedAt).toMatch(/Z$/);
  });

  it("sets scenario metadata correctly", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    expect(report.scenarioId).toBe("test-scenario-v1");
    expect(report.scenarioName).toBe(SCENARIO_NAME);
    expect(report.variant).toBe(VARIANT);
    expect(report.verdict).toBe("PASS");
    expect(report.durationMs).toBe(42);
  });

  it("maps steps without engine diagnostics", () => {
    const result = makeResult({
      steps: [
        { name: "step-a", status: "ok", detail: "good" },
        { name: "step-b", status: "ok" },
      ],
    });
    const report = generateReport(result, SCENARIO_NAME, VARIANT);
    expect(report.steps).toHaveLength(2);
    expect(report.steps[0]?.name).toBe("step-a");
    expect(report.steps[0]?.detail).toBe("good");
    expect(report.diagnostics).toHaveLength(0);
  });
});

// ─── Generator — FAIL report ──────────────────────────────────────────────────

describe("generateReport — FAIL result", () => {
  it("preserves violations with evidenceId linkage", () => {
    const result = makeResult({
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
      evidence: [{ id: "ev-1", kind: "dom_text", label: "leak evidence", value: "MARKER" }],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    expect(report.verdict).toBe("FAIL");
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]?.evidenceId).toBe("ev-1");
    const evidenceIds = report.evidence.map((e) => e.id);
    expect(evidenceIds).toContain("ev-1");
  });

  it("preserves all evidence items", () => {
    const result = makeResult({
      status: "FAIL",
      steps: [{ name: "observe", status: "fail" }],
      violations: [
        { kind: "data_isolation", message: "m", severity: "critical", evidenceId: "ev-a" },
      ],
      evidence: [
        { id: "ev-a", kind: "dom_text", label: "A", value: "va" },
        { id: "ev-b", kind: "storage_snapshot", label: "B", value: "vb" },
      ],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    expect(report.evidence).toHaveLength(2);
  });
});

// ─── Generator — ERROR report ─────────────────────────────────────────────────

describe("generateReport — ERROR result with engine diagnostics", () => {
  it("separates engine diagnostic steps into the diagnostics array", () => {
    const result = makeResult({
      status: "ERROR",
      steps: [
        { name: "step-1", status: "ok" },
        { name: "consistency-check", status: "error", detail: "PASS result carries violations" },
        { name: "cleanup-failure-1", status: "error", detail: "server did not stop" },
      ],
      violations: [],
      evidence: [],
    });
    const report = generateReport(result, SCENARIO_NAME, VARIANT);
    expect(report.steps).toHaveLength(1);
    expect(report.steps[0]?.name).toBe("step-1");
    expect(report.diagnostics).toHaveLength(2);
    expect(report.diagnostics[0]?.name).toBe("consistency-check");
    expect(report.diagnostics[1]?.name).toBe("cleanup-failure-1");
  });

  it("preserves collected evidence on ERROR outcome", () => {
    const result = makeResult({
      status: "ERROR",
      steps: [
        { name: "baseline", status: "ok" },
        { name: "engine-error", status: "error", detail: "unexpected crash" },
      ],
      violations: [],
      evidence: [{ id: "ev-1", kind: "note", label: "baseline", value: "MARKER" }],
    });
    const report = generateReport(result, SCENARIO_NAME, VARIANT);
    expect(report.evidence).toHaveLength(1);
    expect(report.evidence[0]?.id).toBe("ev-1");
  });

  it("includes variant-check diagnostic without scenario steps when variant unsupported", () => {
    const result: ScenarioResult = {
      scenarioId: "test-scenario-v1",
      status: "ERROR",
      steps: [
        { name: "variant-check", status: "error", detail: 'Unsupported variant "bad"' },
      ],
      violations: [],
      evidence: [],
      durationMs: 0,
    };
    const report = generateReport(result, SCENARIO_NAME, "bad");
    expect(report.steps).toHaveLength(0);
    expect(report.diagnostics).toHaveLength(1);
    expect(report.diagnostics[0]?.detail).toContain("bad");
  });
});

// ─── Generator — JSON serialisation ──────────────────────────────────────────

describe("generateReport — JSON serialisation", () => {
  it("round-trips through JSON.stringify and JSON.parse", () => {
    const result = makeResult({
      status: "FAIL",
      steps: [{ name: "observe", status: "fail", detail: "marker found" }],
      violations: [
        { kind: "data_isolation", message: "leak", severity: "critical", evidenceId: "ev-1" },
      ],
      evidence: [{ id: "ev-1", kind: "dom_text", label: "l", value: "v" }],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    const json = JSON.stringify(report, null, 2);
    const parsed = JSON.parse(json) as typeof report;
    expect(parsed.verdict).toBe("FAIL");
    expect(parsed.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(parsed.violations[0]?.evidenceId).toBe("ev-1");
  });
});

// ─── Writer — file export ─────────────────────────────────────────────────────

function tmpPath(name: string): string {
  return join(tmpdir(), `boundarylab-test-${Date.now()}-${name}.json`);
}

const writtenFiles: string[] = [];

afterEach(async () => {
  for (const f of writtenFiles.splice(0)) {
    await rm(f, { force: true });
  }
});

describe("writeReport — file export", () => {
  it("writes valid parseable JSON to the output file", async () => {
    const path = tmpPath("write-test");
    writtenFiles.push(path);
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    await writeReport(report, path);
    expect(existsSync(path)).toBe(true);
    const { readFile } = await import("fs/promises");
    const contents = await readFile(path, "utf-8");
    const parsed = JSON.parse(contents) as typeof report;
    expect(parsed.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(parsed.scenarioId).toBe("test-scenario-v1");
  });

  it("throws FileAlreadyExistsError when the file already exists", async () => {
    const path = tmpPath("overwrite-test");
    writtenFiles.push(path);
    await writeFile(path, "{}", "utf-8");
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    await expect(writeReport(report, path)).rejects.toThrow(FileAlreadyExistsError);
    await expect(writeReport(report, path)).rejects.toThrow(path);
  });

  it("propagates write errors from the filesystem", async () => {
    // Use an invalid path to force a write error
    const badPath = join(tmpdir(), "nonexistent-dir-xxxxxx", "report.json");
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    await expect(writeReport(report, badPath)).rejects.toThrow();
  });
});

// ─── HTML renderer — PASS report ─────────────────────────────────────────────

describe("renderHtml — PASS report", () => {
  it("produces valid HTML containing the scenario name and PASS verdict", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const html = renderHtml(report);
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain(SCENARIO_NAME);
    expect(html).toContain("PASS");
    expect(html).toContain("verdict-badge pass");
    expect(html).toContain("header pass");
  });

  it("contains run metadata fields", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const html = renderHtml(report);
    expect(html).toContain(report.runId);
    expect(html).toContain(report.generatedAt);
    expect(html).toContain(report.scenarioId);
    expect(html).toContain(VARIANT);
  });
});

// ─── HTML renderer — FAIL report ─────────────────────────────────────────────

describe("renderHtml — FAIL report", () => {
  it("renders violation cards with internal anchor links to evidence", () => {
    const result = makeResult({
      status: "FAIL",
      steps: [{ name: "observe", status: "fail" }],
      violations: [
        { kind: "data_isolation", message: "marker leaked", severity: "critical", evidenceId: "ev-leaked" },
      ],
      evidence: [{ id: "ev-leaked", kind: "dom_text", label: "leak evidence", value: "LEAKED-MARKER" }],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    const html = renderHtml(report);
    // Violation links to evidence anchor
    expect(html).toContain('href="#ev-ev-leaked"');
    // Evidence anchor id
    expect(html).toContain('id="ev-ev-leaked"');
    // Both the message and evidence value are rendered
    expect(html).toContain("marker leaked");
    expect(html).toContain("LEAKED-MARKER");
    expect(html).toContain("verdict-badge fail");
  });
});

// ─── HTML renderer — ERROR report ────────────────────────────────────────────

describe("renderHtml — ERROR report with diagnostics", () => {
  it("renders the diagnostics section when diagnostics are present", () => {
    const result = makeResult({
      status: "ERROR",
      steps: [
        { name: "step-1", status: "ok" },
        { name: "consistency-check", status: "error", detail: "PASS result carries violations" },
      ],
      violations: [],
      evidence: [],
    });
    const report = generateReport(result, SCENARIO_NAME, VARIANT);
    const html = renderHtml(report);
    expect(html).toContain("Engine Diagnostics");
    expect(html).toContain("consistency-check");
    expect(html).toContain("PASS result carries violations");
    expect(html).toContain("verdict-badge error");
  });

  it("does NOT render the diagnostics section when diagnostics are empty", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const html = renderHtml(report);
    expect(html).not.toContain("Engine Diagnostics");
  });
});

// ─── HTML renderer — HTML escaping ───────────────────────────────────────────

describe("renderHtml — HTML escaping and injection prevention", () => {
  it("escapes special characters in scenario name", () => {
    const result = makeResult({ scenarioId: "test" });
    const report = generateReport(result, '<script>alert("xss")</script>', VARIANT);
    const html = renderHtml(report);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("escapes special characters in evidence values", () => {
    const result = makeResult({
      status: "FAIL",
      steps: [{ name: "observe", status: "fail" }],
      violations: [
        { kind: "data_isolation", message: "m", severity: "critical", evidenceId: "ev-xss" },
      ],
      evidence: [
        { id: "ev-xss", kind: "dom_text", label: "label", value: '<img src=x onerror=alert(1)>' },
      ],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    const html = renderHtml(report);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("escapes special characters in violation messages", () => {
    const result = makeResult({
      status: "FAIL",
      steps: [{ name: "observe", status: "fail" }],
      violations: [
        { kind: "data_isolation", message: 'Value is "leak" & <dangerous>', severity: "critical", evidenceId: "ev-esc" },
      ],
      evidence: [{ id: "ev-esc", kind: "note", label: "l", value: "v" }],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    const html = renderHtml(report);
    expect(html).not.toContain('<dangerous>');
    expect(html).toContain("&lt;dangerous&gt;");
    expect(html).toContain("&quot;leak&quot;");
    expect(html).toContain("&amp;");
  });

  it("generates safe anchor IDs for evidence with special characters in IDs", () => {
    const result = makeResult({
      status: "FAIL",
      steps: [{ name: "observe", status: "fail" }],
      violations: [
        { kind: "authorization", message: "m", severity: "high", evidenceId: 'ev."weird"<id>' },
      ],
      evidence: [{ id: 'ev."weird"<id>', kind: "note", label: "l", value: "v" }],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    const html = renderHtml(report);
    // No unescaped special chars in anchor id
    expect(html).not.toContain('<id>');
    expect(html).not.toContain('"weird"');
  });
});

// ─── Validator ────────────────────────────────────────────────────────────────

describe("validateReport — schema validation", () => {
  it("accepts a valid report object", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const json = JSON.parse(JSON.stringify(report)) as unknown;
    expect(() => validateReport(json)).not.toThrow();
  });

  it("rejects a non-object", () => {
    expect(() => validateReport("string")).toThrow("expected a JSON object");
    expect(() => validateReport(null)).toThrow("expected a JSON object");
    expect(() => validateReport(42)).toThrow("expected a JSON object");
  });

  it("rejects an unsupported schema version", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const data = { ...JSON.parse(JSON.stringify(report)) as Record<string, unknown>, schemaVersion: "99" };
    expect(() => validateReport(data)).toThrow('Unsupported schema version: "99"');
  });

  it("rejects a missing schema version", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const data = JSON.parse(JSON.stringify(report)) as Record<string, unknown>;
    delete data["schemaVersion"];
    expect(() => validateReport(data)).toThrow("Unsupported schema version");
  });

  it("rejects an invalid verdict", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const data = { ...JSON.parse(JSON.stringify(report)) as Record<string, unknown>, verdict: "UNKNOWN" };
    expect(() => validateReport(data)).toThrow('verdict must be "PASS", "FAIL" or "ERROR"');
  });

  it("rejects a missing required array field", () => {
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const data = JSON.parse(JSON.stringify(report)) as Record<string, unknown>;
    delete data["violations"];
    expect(() => validateReport(data)).toThrow('"violations" must be an array');
  });
});

// ─── Writer — HTML file export ────────────────────────────────────────────────

describe("writeHtmlReport — file export", () => {
  it("writes HTML content to a file", async () => {
    const path = tmpPath("html-write-test");
    path.replace(".json", ".html");
    const htmlPath = path.replace(".json", ".html");
    writtenFiles.push(htmlPath);
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);
    const html = renderHtml(report);
    await writeHtmlReport(html, htmlPath);
    expect(existsSync(htmlPath)).toBe(true);
    const { readFile } = await import("fs/promises");
    const contents = await readFile(htmlPath, "utf-8");
    expect(contents).toContain("<!DOCTYPE html>");
    expect(contents).toContain(SCENARIO_NAME);
  });

  it("throws FileAlreadyExistsError when the HTML file already exists", async () => {
    const htmlPath = tmpPath("html-overwrite").replace(".json", ".html");
    writtenFiles.push(htmlPath);
    await writeFile(htmlPath, "<html/>", "utf-8");
    const html = renderHtml(generateReport(makeResult(), SCENARIO_NAME, VARIANT));
    await expect(writeHtmlReport(html, htmlPath)).rejects.toThrow(FileAlreadyExistsError);
  });
});

// ─── Anchor collision regression ─────────────────────────────────────────────

describe("renderHtml — unique anchor IDs for colliding sanitized evidence IDs", () => {
  it("assigns distinct anchor IDs when two evidence IDs sanitize to the same fragment", () => {
    // "ev.a" and "ev-a" both sanitize to "ev-ev-a" under naive approach
    const result = makeResult({
      status: "FAIL",
      steps: [{ name: "observe", status: "fail" }],
      violations: [
        { kind: "data_isolation", message: "m1", severity: "critical", evidenceId: "ev.a" },
        { kind: "data_isolation", message: "m2", severity: "high", evidenceId: "ev-a" },
      ],
      evidence: [
        { id: "ev.a", kind: "dom_text", label: "l1", value: "v1" },
        { id: "ev-a", kind: "dom_text", label: "l2", value: "v2" },
      ],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    const html = renderHtml(report);

    // Extract all id="..." values from evidence items
    const idMatches = [...html.matchAll(/id="(ev-[^"]+)"/g)].map((m) => m[1]);
    // Must have exactly two distinct anchor IDs
    const uniqueIds = new Set(idMatches);
    expect(uniqueIds.size).toBe(2);

    // Both violations should have clickable links (not missing/ambiguous warnings)
    expect(html).not.toContain("Evidence not found");
    expect(html).not.toContain("Ambiguous evidence");
  });
});

// ─── Missing and ambiguous evidence references ───────────────────────────────

describe("renderHtml — missing and ambiguous evidence references", () => {
  it("displays a warning when a violation references a missing evidence ID", () => {
    const result = makeResult({
      status: "FAIL",
      steps: [{ name: "observe", status: "fail" }],
      violations: [
        { kind: "data_isolation", message: "leak", severity: "critical", evidenceId: "no-such-ev" },
      ],
      evidence: [{ id: "other-ev", kind: "note", label: "l", value: "v" }],
    });
    const report = generateReport(result, SCENARIO_NAME, "leaky");
    const html = renderHtml(report);
    expect(html).toContain("Evidence not found");
    expect(html).toContain("no-such-ev");
    // No broken link pointing to missing anchor
    expect(html).not.toContain('href="#ev-no-such-ev"');
  });

  it("displays an ambiguous warning when two evidence items share the same ID", () => {
    // Runner would catch this, but renderer must also handle it defensively
    const report: import("./types.js").BoundaryLabReport = {
      schemaVersion: "1",
      boundaryLabVersion: "0.1.0",
      runId: "test-run",
      generatedAt: new Date().toISOString(),
      scenarioId: "test",
      scenarioName: "Test",
      variant: "clean",
      verdict: "FAIL",
      durationMs: 1,
      steps: [],
      violations: [
        { kind: "data_isolation", message: "m", severity: "critical", evidenceId: "dup-ev" },
      ],
      evidence: [
        { id: "dup-ev", kind: "note", label: "first", value: "v1" },
        { id: "dup-ev", kind: "note", label: "second", value: "v2" },
      ],
      diagnostics: [],
    };
    const html = renderHtml(report);
    expect(html).toContain("Ambiguous evidence");
    expect(html).toContain("dup-ev");
    // Should not produce a plain link
    expect(html).not.toContain('class="ev-link"');
  });
});

// ─── Concurrent write protection ─────────────────────────────────────────────

describe("writeReport / writeHtmlReport — exclusive create under concurrency", () => {
  it("exactly one of two concurrent JSON writes to the same path succeeds", async () => {
    const path = tmpPath("concurrent-json");
    writtenFiles.push(path);
    const report = generateReport(makeResult(), SCENARIO_NAME, VARIANT);

    const results = await Promise.allSettled([
      writeReport(report, path),
      writeReport(report, path),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === "rejected") {
      expect(rejected[0].reason).toBeInstanceOf(FileAlreadyExistsError);
    }
  });

  it("exactly one of two concurrent HTML writes to the same path succeeds", async () => {
    const htmlPath = tmpPath("concurrent-html").replace(".json", ".html");
    writtenFiles.push(htmlPath);
    const html = renderHtml(generateReport(makeResult(), SCENARIO_NAME, VARIANT));

    const results = await Promise.allSettled([
      writeHtmlReport(html, htmlPath),
      writeHtmlReport(html, htmlPath),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    expect(fulfilled).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    if (rejected?.status === "rejected") {
      expect(rejected.reason).toBeInstanceOf(FileAlreadyExistsError);
    }
  });
});

// ─── Validator — nested field type checks ────────────────────────────────────

describe("validateReport — nested field type validation", () => {
  function baseValid(): Record<string, unknown> {
    return JSON.parse(JSON.stringify(generateReport(makeResult(), SCENARIO_NAME, VARIANT))) as Record<string, unknown>;
  }

  it("rejects a step with an invalid status", () => {
    const data = baseValid();
    (data["steps"] as Array<Record<string, unknown>>).push({ name: "bad-step", status: "unknown" });
    expect(() => validateReport(data)).toThrow('status must be "ok", "fail", "error", or "skip"');
  });

  it("rejects a step with a missing name", () => {
    const data = baseValid();
    (data["steps"] as Array<Record<string, unknown>>).push({ name: "", status: "ok" });
    expect(() => validateReport(data)).toThrow("name must be a non-empty string");
  });

  it("rejects a violation with a missing evidenceId", () => {
    const data = baseValid();
    (data["violations"] as Array<Record<string, unknown>>).push({
      kind: "data_isolation", message: "m", severity: "critical", evidenceId: "",
    });
    expect(() => validateReport(data)).toThrow("evidenceId must be a non-empty string");
  });

  it("rejects an evidence item with a missing id", () => {
    const data = baseValid();
    (data["evidence"] as Array<Record<string, unknown>>).push({
      id: "", kind: "note", label: "l", value: "v",
    });
    expect(() => validateReport(data)).toThrow("evidence");
  });

  it("rejects a diagnostic with a missing name", () => {
    const data = baseValid();
    (data["diagnostics"] as Array<Record<string, unknown>>).push({ name: "" });
    expect(() => validateReport(data)).toThrow("name must be a non-empty string");
  });
});
