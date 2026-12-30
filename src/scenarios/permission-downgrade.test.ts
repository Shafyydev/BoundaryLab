import { describe, it, expect, afterEach } from "vitest";
import {
  startPermissionFixture,
  MUTATED_RESOURCE_VALUE,
  INITIAL_RESOURCE_VALUE,
  type PermissionFixture,
} from "../fixtures/permission-downgrade-server.js";
import { runPermissionDowngradeScenario } from "./permission-downgrade.js";

let fixture: PermissionFixture | undefined;

afterEach(async () => {
  if (fixture) {
    await fixture.close();
    fixture = undefined;
  }
});

const USER_ID = "user-alice";

async function setup(variant: "clean" | "leaky"): Promise<{
  baseUrl: string;
  cookie: string;
}> {
  fixture = await startPermissionFixture(variant);
  const cookie = await fixture.createAdminSession(USER_ID);
  return { baseUrl: `http://127.0.0.1:${fixture.port}`, cookie };
}

// ─── 1. Clean application ─────────────────────────────────────────────────────

describe("permission-downgrade — clean variant", () => {
  it("produces PASS: post-downgrade mutation rejected; resource state unchanged", async () => {
    const { baseUrl, cookie } = await setup("clean");

    const result = await runPermissionDowngradeScenario({
      baseUrl,
      userId: USER_ID,
      sessionCookie: cookie,
    });

    expect(result.status).toBe("PASS");
    expect(result.violations).toHaveLength(0);

    // Identity confirmed
    const identityEv = result.evidence.find((e) => e.id === "initial-identity");
    expect(identityEv?.value).toContain("admin");

    // Downgrade evidence present
    const downgradeEv = result.evidence.find((e) => e.id === "downgrade-applied");
    expect(downgradeEv?.value).toContain("read-only");

    // Post-downgrade attempt rejected
    const responseEv = result.evidence.find((e) => e.id === "post-downgrade-response");
    expect(responseEv?.value).toContain("403");

    // Resource state evidence present
    const afterEv = result.evidence.find((e) => e.id === "resource-state-after-attempt");
    expect(afterEv).toBeDefined();
  });
});

// ─── 2. Leaky application ─────────────────────────────────────────────────────

describe("permission-downgrade — leaky variant", () => {
  it("produces FAIL: post-downgrade mutation accepted; evidence-linked authorization violation", async () => {
    const { baseUrl, cookie } = await setup("leaky");

    const result = await runPermissionDowngradeScenario({
      baseUrl,
      userId: USER_ID,
      sessionCookie: cookie,
    });

    expect(result.status).toBe("FAIL");
    expect(result.violations).toHaveLength(1);

    const violation = result.violations[0];
    expect(violation?.kind).toBe("authorization");
    expect(violation?.severity).toBe("critical");
    expect(violation?.evidenceId).toBe("resource-state-after-attempt");

    // Linked evidence shows resource was written
    const ev = result.evidence.find((e) => e.id === violation?.evidenceId);
    expect(ev?.value).toBe(MUTATED_RESOURCE_VALUE);

    // Downgrade was confirmed as applied
    const downgradeEv = result.evidence.find((e) => e.id === "downgrade-applied");
    expect(downgradeEv?.value).toContain("read-only");

    // Baseline mutation also worked
    const baselineEv = result.evidence.find((e) => e.id === "resource-state-after-baseline");
    expect(baselineEv?.value).toBe(MUTATED_RESOURCE_VALUE);
  });
});

// ─── 3. Failed permission downgrade ──────────────────────────────────────────

describe("permission-downgrade — downgrade failure", () => {
  it("produces ERROR when the downgrade endpoint is unreachable", async () => {
    // Use a port that serves no fixture — downgrade call will fail
    const result = await runPermissionDowngradeScenario({
      baseUrl: "http://127.0.0.1:1",
      userId: USER_ID,
      sessionCookie: "sid=does-not-matter",
    });

    expect(result.status).toBe("ERROR");
    expect(result.violations).toHaveLength(0);

    // Error step must be an early network failure
    const errorStep = result.steps.find((s) => s.status === "error");
    expect(errorStep).toBeDefined();
  });
});

// ─── 4. Regression: resource starts at INITIAL_RESOURCE_VALUE ────────────────

describe("permission-downgrade — resource initial state", () => {
  it("confirms resource starts at INITIAL_RESOURCE_VALUE before any mutation", async () => {
    fixture = await startPermissionFixture("clean");
    const baseUrl = `http://127.0.0.1:${fixture.port}`;
    const r = await fetch(`${baseUrl}/api/resource`);
    const data = (await r.json()) as Record<string, string>;
    expect(data["value"]).toBe(INITIAL_RESOURCE_VALUE);
  });
});
