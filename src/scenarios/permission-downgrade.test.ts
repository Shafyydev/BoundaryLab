import { describe, it, expect, afterEach } from "vitest";
import {
  startPermissionFixture,
  BASELINE_RESOURCE_VALUE,
  SECONDARY_RESOURCE_VALUE,
  type PermissionFixture,
} from "../fixtures/permission-downgrade-server.js";
import { openBrowser } from "../adapters/browser.js";
import { runPermissionDowngradeScenario } from "./permission-downgrade.js";
import type { Browser } from "playwright";

let fixture: PermissionFixture | undefined;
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

const USER_ID = "user-alice";

async function setup(variant: "clean" | "leaky" | "silent"): Promise<{
  baseUrl: string;
  newSession: Awaited<ReturnType<typeof openBrowser>>["newSession"];
}> {
  fixture = await startPermissionFixture(variant);
  const adapter = await openBrowser({ headless: true });
  browser = adapter.browser;
  return { baseUrl: `http://127.0.0.1:${fixture.port}`, newSession: adapter.newSession };
}

// ─── 1. Clean application ─────────────────────────────────────────────────────

describe("permission-downgrade — clean variant", () => {
  it("produces PASS: post-downgrade mutation denied; resource state unchanged", async () => {
    const { baseUrl, newSession } = await setup("clean");
    const session = await newSession();
    try {
      const result = await runPermissionDowngradeScenario({
        page: session.page,
        baseUrl,
        userId: USER_ID,
      });

      expect(result.status).toBe("PASS");
      expect(result.violations).toHaveLength(0);

      // Downgrade evidence present
      const downgradeEv = result.evidence.find((e) => e.id === "downgrade-applied");
      expect(downgradeEv?.value).toContain("read-only");

      // HTTP denied
      const responseEv = result.evidence.find((e) => e.id === "post-downgrade-response");
      expect(responseEv?.value).toContain("403");

      // Resource unchanged — before and after values must both be BASELINE
      const beforeEv = result.evidence.find((e) => e.id === "resource-state-before-attempt");
      const afterEv = result.evidence.find((e) => e.id === "resource-state-after-attempt");
      expect(beforeEv?.value).toBe(BASELINE_RESOURCE_VALUE);
      expect(afterEv?.value).toBe(BASELINE_RESOURCE_VALUE);
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 2. Leaky application ─────────────────────────────────────────────────────

describe("permission-downgrade — leaky variant", () => {
  it("produces FAIL: state changed to SECONDARY_RESOURCE_VALUE — evidence-linked authorization violation", async () => {
    const { baseUrl, newSession } = await setup("leaky");
    const session = await newSession();
    try {
      const result = await runPermissionDowngradeScenario({
        page: session.page,
        baseUrl,
        userId: USER_ID,
      });

      expect(result.status).toBe("FAIL");
      expect(result.violations).toHaveLength(1);

      const violation = result.violations[0];
      expect(violation?.kind).toBe("authorization");
      expect(violation?.severity).toBe("critical");
      expect(violation?.evidenceId).toBe("resource-state-after-attempt");

      // Linked evidence shows resource was changed to the secondary value
      const afterEv = result.evidence.find((e) => e.id === violation?.evidenceId);
      expect(afterEv?.value).toBe(SECONDARY_RESOURCE_VALUE);

      // Before the attempt it was BASELINE, confirming the delta is unambiguous
      const beforeEv = result.evidence.find((e) => e.id === "resource-state-before-attempt");
      expect(beforeEv?.value).toBe(BASELINE_RESOURCE_VALUE);
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 3. Silent application (HTTP 200 but no persist) ─────────────────────────

describe("permission-downgrade — silent variant", () => {
  it("produces ERROR: HTTP 200 returned but resource state unchanged — inconclusive", async () => {
    const { baseUrl, newSession } = await setup("silent");
    const session = await newSession();
    try {
      const result = await runPermissionDowngradeScenario({
        page: session.page,
        baseUrl,
        userId: USER_ID,
      });

      expect(result.status).toBe("ERROR");
      expect(result.violations).toHaveLength(0);

      const errorStep = result.steps.find((s) => s.status === "error");
      expect(errorStep).toBeDefined();

      // If the scenario reached the verdict step, we can verify the HTTP 200 + no-write signals
      const responseEv = result.evidence.find((e) => e.id === "post-downgrade-response");
      const afterEv = result.evidence.find((e) => e.id === "resource-state-after-attempt");
      if (responseEv !== undefined && afterEv !== undefined) {
        expect(responseEv.value).toContain("200");
        expect(afterEv.value).toBe(BASELINE_RESOURCE_VALUE);
        expect(afterEv.value).not.toBe(SECONDARY_RESOURCE_VALUE);
        expect(errorStep?.name).toBe("verify-authorization");
      }
    } finally {
      await session.close();
    }
  }, 30_000);
});

// ─── 4. Failed permission downgrade ──────────────────────────────────────────

describe("permission-downgrade — downgrade failure", () => {
  it("produces ERROR when the fixture server is unreachable", async () => {
    const adapter = await openBrowser({ headless: true });
    browser = adapter.browser;
    const session = await adapter.newSession();
    try {
      const result = await runPermissionDowngradeScenario({
        page: session.page,
        baseUrl: "http://127.0.0.1:1",
        userId: USER_ID,
      });

      expect(result.status).toBe("ERROR");
      expect(result.violations).toHaveLength(0);

      const errorStep = result.steps.find((s) => s.status === "error");
      expect(errorStep).toBeDefined();
    } finally {
      await session.close();
    }
  }, 15_000);
});
