import { describe, it, expect, afterEach } from "vitest";
import {
  startDelayedResponseFixture,
  DR_EXPECTED_MARKERS,
  type DelayedResponseFixture,
} from "../fixtures/delayed-response-server.js";
import { openBrowser } from "../adapters/browser.js";
import { runDelayedResponseScenario } from "./delayed-response.js";
import type { Browser } from "playwright";

let fixture: DelayedResponseFixture | undefined;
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

const BASE_CTX = {
  accountA: "account-a",
  accountB: "account-b",
  expectedMarkerA: DR_EXPECTED_MARKERS["account-a"] as string,
  expectedMarkerB: DR_EXPECTED_MARKERS["account-b"] as string,
};

async function setup(variant: "clean" | "leaky"): Promise<{
  baseUrl: string;
  newSession: Awaited<ReturnType<typeof openBrowser>>["newSession"];
}> {
  fixture = await startDelayedResponseFixture(variant);
  const adapter = await openBrowser({ headless: true });
  browser = adapter.browser;
  return { baseUrl: `http://127.0.0.1:${fixture.port}`, newSession: adapter.newSession };
}

// ─── 1. Clean application ───────────────────────────────────────────────────

describe("delayed-response — clean variant", () => {
  it("produces PASS: stale response discarded, event ordering proven by evidence", async () => {
    const { baseUrl, newSession } = await setup("clean");
    const session = await newSession();
    try {
      const result = await runDelayedResponseScenario({
        ...BASE_CTX,
        page: session.page,
        baseUrl,
      });

      expect(result.status).toBe("PASS");
      expect(result.violations).toHaveLength(0);

      // Positive baseline evidence present for both accounts
      expect(result.evidence.find((e) => e.id === "baseline-account-a")?.value)
        .toBe(BASE_CTX.expectedMarkerA);
      expect(result.evidence.find((e) => e.id === "baseline-account-b")?.value)
        .toBe(BASE_CTX.expectedMarkerB);

      // Event ordering evidence must all be present
      expect(result.evidence.find((e) => e.id === "request-initiated")).toBeDefined();
      expect(result.evidence.find((e) => e.id === "response-held")).toBeDefined();
      expect(result.evidence.find((e) => e.id === "account-b-before-release")).toBeDefined();
      expect(result.evidence.find((e) => e.id === "response-released")).toBeDefined();

      // State confirms discard, not apply
      const stateEv = result.evidence.find((e) => e.id === "processing-state");
      expect(stateEv?.value).toBe("discarded");
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 2. Leaky application ────────────────────────────────────────────────────

describe("delayed-response — leaky variant", () => {
  it("produces FAIL: stale response applied; evidence-linked data_isolation violation", async () => {
    const { baseUrl, newSession } = await setup("leaky");
    const session = await newSession();
    try {
      const result = await runDelayedResponseScenario({
        ...BASE_CTX,
        page: session.page,
        baseUrl,
      });

      expect(result.status).toBe("FAIL");
      expect(result.violations).toHaveLength(1);

      const violation = result.violations[0];
      expect(violation?.kind).toBe("data_isolation");
      expect(violation?.severity).toBe("critical");
      expect(violation?.evidenceId).toBe("private-data-after-release");

      // The linked evidence must contain Account A's marker
      const ev = result.evidence.find((e) => e.id === violation?.evidenceId);
      expect(ev?.value).toBe(BASE_CTX.expectedMarkerA);

      // Event ordering evidence confirms Account B was active before release
      const beforeRelease = result.evidence.find((e) => e.id === "account-b-before-release");
      expect(beforeRelease).toBeDefined();

      // State confirms apply
      expect(result.evidence.find((e) => e.id === "processing-state")?.value).toBe("applied");
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 3. Fault synchronization failure ────────────────────────────────────────

describe("delayed-response — fault synchronization failure", () => {
  it("produces ERROR when the intercepted request is never made", async () => {
    const { baseUrl, newSession } = await setup("clean");
    const session = await newSession();
    try {
      const result = await runDelayedResponseScenario({
        ...BASE_CTX,
        page: session.page,
        baseUrl,
        // Override interceptUrl to a path the fixture never serves
        interceptUrl: `${baseUrl}/api/never-requested`,
        captureTimeoutMs: 1_500,
      });

      expect(result.status).toBe("ERROR");
      expect(result.status).not.toBe("PASS");
      expect(result.status).not.toBe("FAIL");
      expect(result.violations).toHaveLength(0);

      // The error step must be hold-response (not unhandled-error)
      const errorStep = result.steps.find((s) => s.status === "error");
      expect(errorStep?.name).toBe("hold-response");
      expect(errorStep?.detail).toContain("Fault synchronization failure");

      // Fault sync failure evidence present
      const faultEv = result.evidence.find((e) => e.id === "fault-sync-failure");
      expect(faultEv).toBeDefined();
    } finally {
      await session.close();
    }
  }, 15_000);
});
