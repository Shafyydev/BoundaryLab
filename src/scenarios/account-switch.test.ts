import { describe, it, expect, afterEach } from "vitest";
import { startFixture, EXPECTED_MARKERS, type FixtureServer } from "../fixtures/server.js";
import { openBrowser } from "../adapters/browser.js";
import { runAccountSwitchScenario } from "./account-switch.js";
import type { Browser } from "playwright";

let fixture: FixtureServer | undefined;
let browser: Browser | undefined;

afterEach(async () => {
  if (browser) {
    await browser.close();
    browser = undefined;
  }
  if (fixture) {
    await fixture.close();
    fixture = undefined;
  }
});

const CTX = {
  accountA: "account-a",
  accountB: "account-b",
  expectedMarkerA: EXPECTED_MARKERS["account-a"] as string,
  expectedMarkerB: EXPECTED_MARKERS["account-b"] as string,
};

async function setup(variant: Parameters<typeof startFixture>[0]): Promise<{
  baseUrl: string;
  newSession: Awaited<ReturnType<typeof openBrowser>>["newSession"];
}> {
  fixture = await startFixture(variant);
  const adapter = await openBrowser({ headless: true });
  browser = adapter.browser;
  return { baseUrl: `http://127.0.0.1:${fixture.port}`, newSession: adapter.newSession };
}

// ─── 1. Clean application ───────────────────────────────────────────────────

describe("account-switch — clean variant", () => {
  it("produces PASS: baseline markers confirmed, no isolation violation", async () => {
    const { baseUrl, newSession } = await setup("clean");
    const session = await newSession();
    try {
      const result = await runAccountSwitchScenario({ page: session.page, baseUrl, ...CTX });

      expect(result.status).toBe("PASS");
      expect(result.violations).toHaveLength(0);

      // Positive baseline evidence must be present
      const baseA = result.evidence.find((e) => e.id === "baseline-marker-a");
      const baseB = result.evidence.find((e) => e.id === "baseline-marker-b");
      expect(baseA?.value).toBe(CTX.expectedMarkerA);
      expect(baseB?.value).toBe(CTX.expectedMarkerB);

      // Both observation channels report clean
      const domObs = result.evidence.find((e) => e.id === "observe-dom-leaked-marker");
      const storeObs = result.evidence.find((e) => e.id === "observe-storage-prev-marker");
      expect(domObs?.value).toBe("(absent)");
      expect(storeObs?.value).toBe("(absent)");
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 2. Visible data leak (leaky variant) ───────────────────────────────────

describe("account-switch — leaky variant (DOM + storage)", () => {
  it("produces FAIL: DOM and storage violations, each with matching evidence", async () => {
    const { baseUrl, newSession } = await setup("leaky");
    const session = await newSession();
    try {
      const result = await runAccountSwitchScenario({ page: session.page, baseUrl, ...CTX });

      expect(result.status).toBe("FAIL");

      // Both channels should detect the leak
      const domViolation = result.violations.find((v) => v.evidenceId === "observe-dom-leaked-marker");
      const storeViolation = result.violations.find((v) => v.evidenceId === "observe-storage-prev-marker");
      expect(domViolation).toBeDefined();
      expect(storeViolation).toBeDefined();

      // Each violation must reference evidence that actually contains the leaked marker
      const domEv = result.evidence.find((e) => e.id === "observe-dom-leaked-marker");
      const storeEv = result.evidence.find((e) => e.id === "observe-storage-prev-marker");
      expect(domEv?.value).toBe(CTX.expectedMarkerA);
      expect(storeEv?.value).toBe(CTX.expectedMarkerA);

      // Violation must not be reported without its evidence
      expect(domViolation?.kind).toBe("data_isolation");
      expect(storeViolation?.kind).toBe("data_isolation");

      // Positive baseline still present
      expect(result.evidence.find((e) => e.id === "baseline-marker-a")?.value).toBe(CTX.expectedMarkerA);
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 3. Storage-only data leak ───────────────────────────────────────────────

describe("account-switch — storage-only variant", () => {
  it("produces FAIL: storage violation but no DOM violation", async () => {
    const { baseUrl, newSession } = await setup("storage-only");
    const session = await newSession();
    try {
      const result = await runAccountSwitchScenario({ page: session.page, baseUrl, ...CTX });

      expect(result.status).toBe("FAIL");

      // Storage violation must be present
      const storeViolation = result.violations.find((v) => v.evidenceId === "observe-storage-prev-marker");
      expect(storeViolation).toBeDefined();
      expect(storeViolation?.kind).toBe("data_isolation");

      // DOM violation must NOT be present (marker is not visible in rendered text)
      const domViolation = result.violations.find((v) => v.evidenceId === "observe-dom-leaked-marker");
      expect(domViolation).toBeUndefined();

      // DOM observation channel confirms marker is absent from DOM
      const domEv = result.evidence.find((e) => e.id === "observe-dom-leaked-marker");
      expect(domEv?.value).toBe("(absent)");

      // Storage observation channel confirms marker is present in storage
      const storeEv = result.evidence.find((e) => e.id === "observe-storage-prev-marker");
      expect(storeEv?.value).toBe(CTX.expectedMarkerA);
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 4. Missing baseline ─────────────────────────────────────────────────────

describe("account-switch — missing baseline (fixture omits #private-marker)", () => {
  it("produces ERROR: baseline absent — not classified as PASS or FAIL", async () => {
    const { baseUrl, newSession } = await setup("missing-marker");
    const session = await newSession();
    try {
      const result = await runAccountSwitchScenario({ page: session.page, baseUrl, ...CTX });

      expect(result.status).toBe("ERROR");
      expect(result.status).not.toBe("PASS");
      expect(result.status).not.toBe("FAIL");
      expect(result.violations).toHaveLength(0);

      // The error step must identify the missing baseline, not an unrelated failure
      const errorStep = result.steps.find((s) => s.status === "error");
      expect(errorStep?.name).toBe("baseline-marker-a");
      expect(errorStep?.detail).toContain("absent");
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 5. Execution failure (unreachable fixture) ───────────────────────────────

describe("account-switch — execution failure", () => {
  it("produces ERROR when the fixture is unreachable", async () => {
    const adapter = await openBrowser({ headless: true });
    browser = adapter.browser;
    const session = await adapter.newSession();
    try {
      const result = await runAccountSwitchScenario({
        page: session.page,
        baseUrl: "http://127.0.0.1:1",
        ...CTX,
      });
      expect(result.status).toBe("ERROR");
      expect(result.violations).toHaveLength(0);
    } finally {
      await session.close();
    }
  }, 30_000);
});
