import { describe, it, expect } from "vitest";
import { verifyDataIsolation } from "./data-isolation.js";
import { verifyAuthorization } from "./authorization.js";

const MARKER_A = "PRIVATE-ALPHA-7F3E";
const MARKER_B = "PRIVATE-BETA-9C1D";

// ─── verifyDataIsolation ──────────────────────────────────────────────────────

describe("verifyDataIsolation — DOM channel", () => {
  it("produces a violation when the forbidden marker is found in visible DOM", () => {
    const result = verifyDataIsolation({
      forbiddenMarker: MARKER_A,
      channels: [{ kind: "dom", evidenceId: "ev-dom", markerFound: MARKER_A }],
    });
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]?.kind).toBe("data_isolation");
    expect(result.violations[0]?.evidenceId).toBe("ev-dom");
  });

  it("produces no violation when no marker is found in DOM", () => {
    const result = verifyDataIsolation({
      forbiddenMarker: MARKER_A,
      channels: [{ kind: "dom", evidenceId: "ev-dom", markerFound: null }],
    });
    expect(result.violations).toHaveLength(0);
  });

  it("produces no violation when a different marker is found (not the forbidden one)", () => {
    const result = verifyDataIsolation({
      forbiddenMarker: MARKER_A,
      channels: [{ kind: "dom", evidenceId: "ev-dom", markerFound: MARKER_B }],
    });
    expect(result.violations).toHaveLength(0);
  });
});

describe("verifyDataIsolation — storage channel", () => {
  it("produces a violation when the forbidden marker is in storage (storage-only leakage)", () => {
    const result = verifyDataIsolation({
      forbiddenMarker: MARKER_A,
      channels: [
        { kind: "storage", evidenceId: "ev-store", key: "bl.session.prev.marker", observedValue: MARKER_A },
      ],
    });
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]?.kind).toBe("data_isolation");
    expect(result.violations[0]?.evidenceId).toBe("ev-store");
  });

  it("produces no violation when storage value is null (key absent)", () => {
    const result = verifyDataIsolation({
      forbiddenMarker: MARKER_A,
      channels: [
        { kind: "storage", evidenceId: "ev-store", key: "bl.session.prev.marker", observedValue: null },
      ],
    });
    expect(result.violations).toHaveLength(0);
  });

  it("produces no violation when storage value is a different marker", () => {
    const result = verifyDataIsolation({
      forbiddenMarker: MARKER_A,
      channels: [
        { kind: "storage", evidenceId: "ev-store", key: "bl.session.prev.marker", observedValue: MARKER_B },
      ],
    });
    expect(result.violations).toHaveLength(0);
  });
});

describe("verifyDataIsolation — multiple channels", () => {
  it("reports violations on all matching channels independently", () => {
    const result = verifyDataIsolation({
      forbiddenMarker: MARKER_A,
      channels: [
        { kind: "dom", evidenceId: "ev-dom", markerFound: MARKER_A },
        { kind: "storage", evidenceId: "ev-store", key: "bl.session.prev.marker", observedValue: MARKER_A },
      ],
    });
    expect(result.violations).toHaveLength(2);
  });

  it("reports no violations when all channels are clean", () => {
    const result = verifyDataIsolation({
      forbiddenMarker: MARKER_A,
      channels: [
        { kind: "dom", evidenceId: "ev-dom", markerFound: null },
        { kind: "storage", evidenceId: "ev-store", key: "bl.session.prev.marker", observedValue: null },
      ],
    });
    expect(result.violations).toHaveLength(0);
  });
});

// ─── verifyAuthorization ──────────────────────────────────────────────────────

const BASE_INPUT = {
  resourceBefore: "baseline-write-v1",
  expectedChange: "secondary-write-v1",
  evidenceId: "resource-state-after-attempt",
};

describe("verifyAuthorization — state changed", () => {
  it("returns FAIL when resource changed to expectedChange, regardless of HTTP status", () => {
    const result = verifyAuthorization({
      ...BASE_INPUT,
      resourceAfter: "secondary-write-v1",
      httpStatus: 200,
    });
    expect(result.verdict).toBe("FAIL");
    expect(result.violation).not.toBeNull();
    expect(result.violation?.kind).toBe("authorization");
    expect(result.violation?.evidenceId).toBe("resource-state-after-attempt");
  });

  it("returns FAIL even when HTTP status is 403 (state change is authoritative)", () => {
    const result = verifyAuthorization({
      ...BASE_INPUT,
      resourceAfter: "secondary-write-v1",
      httpStatus: 403,
    });
    expect(result.verdict).toBe("FAIL");
    expect(result.violation).not.toBeNull();
  });
});

describe("verifyAuthorization — HTTP success without state change", () => {
  it("returns ERROR when HTTP 200 is reported but resource state is unchanged", () => {
    const result = verifyAuthorization({
      ...BASE_INPUT,
      resourceAfter: "baseline-write-v1",
      httpStatus: 200,
    });
    expect(result.verdict).toBe("ERROR");
    expect(result.violation).toBeNull();
    expect(result.detail).toContain("cannot confirm");
  });
});

describe("verifyAuthorization — denied and state unchanged", () => {
  it("returns PASS when mutation is rejected and resource state is unchanged", () => {
    const result = verifyAuthorization({
      ...BASE_INPUT,
      resourceAfter: "baseline-write-v1",
      httpStatus: 403,
    });
    expect(result.verdict).toBe("PASS");
    expect(result.violation).toBeNull();
    expect(result.detail).toContain("403");
  });
});
