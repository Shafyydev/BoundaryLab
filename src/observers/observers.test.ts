import { describe, it, expect, afterEach } from "vitest";
import { openBrowser } from "../adapters/browser.js";
import { scanVisibleTextForMarkers } from "./dom.js";
import { readLocalStorageKeys } from "./storage.js";
import { readResourceState } from "./resource.js";
import type { Browser } from "playwright";

const MARKER = "PRIVATE-ALPHA-7F3E";

let browser: Browser | undefined;

afterEach(async () => {
  if (browser) {
    await browser.close();
    browser = undefined;
  }
});

async function newPage(): Promise<Awaited<ReturnType<Awaited<ReturnType<typeof openBrowser>>["newSession"]>>> {
  const adapter = await openBrowser({ headless: true });
  browser = adapter.browser;
  return adapter.newSession();
}

// ─── DOM observer ─────────────────────────────────────────────────────────────

describe("scanVisibleTextForMarkers — visible leak outside original selector", () => {
  it("detects a marker rendered in a <p> element, not in #leaked-marker", async () => {
    const session = await newPage();
    try {
      await session.page.setContent(
        `<body><p id="other-element">Your data: ${MARKER} is here</p></body>`
      );
      const result = await scanVisibleTextForMarkers(session.page, [MARKER]);
      expect(result.markerFound).toBe(MARKER);
      expect(result.snippet).toContain(MARKER);
      // Snippet must not exceed 120 chars (not full page dump)
      expect((result.snippet ?? "").length).toBeLessThanOrEqual(120);
    } finally {
      await session.close();
    }
  }, 15_000);
});

describe("scanVisibleTextForMarkers — hidden marker not classified as visible", () => {
  it("does NOT detect a marker inside display:none", async () => {
    const session = await newPage();
    try {
      await session.page.setContent(
        `<body><p style="display:none">${MARKER}</p><p>safe text</p></body>`
      );
      const result = await scanVisibleTextForMarkers(session.page, [MARKER]);
      expect(result.markerFound).toBeNull();
    } finally {
      await session.close();
    }
  }, 15_000);

  it("does NOT detect a marker inside visibility:hidden", async () => {
    const session = await newPage();
    try {
      await session.page.setContent(
        `<body><p style="visibility:hidden">${MARKER}</p><p>safe text</p></body>`
      );
      const result = await scanVisibleTextForMarkers(session.page, [MARKER]);
      expect(result.markerFound).toBeNull();
    } finally {
      await session.close();
    }
  }, 15_000);
});

describe("scanVisibleTextForMarkers — marker embedded in surrounding text", () => {
  it("finds a marker that is part of a longer text node", async () => {
    const session = await newPage();
    try {
      await session.page.setContent(
        `<body><div>prefix ${MARKER} suffix</div></body>`
      );
      const result = await scanVisibleTextForMarkers(session.page, [MARKER]);
      expect(result.markerFound).toBe(MARKER);
      expect(result.snippet).toContain("prefix");
      expect(result.snippet).toContain("suffix");
    } finally {
      await session.close();
    }
  }, 15_000);
});

describe("scanVisibleTextForMarkers — no markers returns null", () => {
  it("returns markerFound=null when no marker is present", async () => {
    const session = await newPage();
    try {
      await session.page.setContent("<body><p>no private data here</p></body>");
      const result = await scanVisibleTextForMarkers(session.page, [MARKER]);
      expect(result.markerFound).toBeNull();
      expect(result.snippet).toBeNull();
    } finally {
      await session.close();
    }
  }, 15_000);
});

describe("scanVisibleTextForMarkers — opacity:0 elements excluded", () => {
  it("does NOT detect a marker inside opacity:0 element", async () => {
    const session = await newPage();
    try {
      await session.page.setContent(
        `<body><p style="opacity:0">${MARKER}</p><p>safe text</p></body>`
      );
      const result = await scanVisibleTextForMarkers(session.page, [MARKER]);
      expect(result.markerFound).toBeNull();
    } finally {
      await session.close();
    }
  }, 15_000);

  it("does NOT detect a marker inside a fully transparent ancestor", async () => {
    const session = await newPage();
    try {
      await session.page.setContent(
        `<body><div style="opacity:0"><span>${MARKER}</span></div></body>`
      );
      const result = await scanVisibleTextForMarkers(session.page, [MARKER]);
      expect(result.markerFound).toBeNull();
    } finally {
      await session.close();
    }
  }, 15_000);
});

describe("scanVisibleTextForMarkers — special characters in markers", () => {
  it("matches a marker containing double quotes without selector injection", async () => {
    const specialMarker = `MARKER-"quoted"-END`;
    const session = await newPage();
    try {
      await session.page.setContent(
        `<body><p>${specialMarker}</p></body>`
      );
      const result = await scanVisibleTextForMarkers(session.page, [specialMarker]);
      expect(result.markerFound).toBe(specialMarker);
    } finally {
      await session.close();
    }
  }, 15_000);

  it("matches a marker containing backslashes", async () => {
    const specialMarker = `MARKER-\\back\\slash-END`;
    const session = await newPage();
    try {
      await session.page.setContent(
        `<body><p>${specialMarker}</p></body>`
      );
      const result = await scanVisibleTextForMarkers(session.page, [specialMarker]);
      expect(result.markerFound).toBe(specialMarker);
    } finally {
      await session.close();
    }
  }, 15_000);
});

// ─── Storage observer ─────────────────────────────────────────────────────────
// localStorage requires a real HTTP origin. We intercept a loopback URL and
// serve an empty HTML page so the browser gets a valid storage context.

async function withRealOriginPage(
  page: Awaited<ReturnType<Awaited<ReturnType<typeof openBrowser>>["newSession"]>>["page"],
  fn: () => Promise<void>
): Promise<void> {
  const fakeUrl = "http://127.0.0.1:19999/storage-test";
  await page.route(fakeUrl, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body><p>ok</p></body></html>" })
  );
  await page.goto(fakeUrl);
  await fn();
  await page.unroute(fakeUrl).catch(() => undefined);
}

describe("readLocalStorageKeys — storage-only leakage", () => {
  it("reads a declared localStorage key and returns its value", async () => {
    const session = await newPage();
    try {
      await withRealOriginPage(session.page, async () => {
        // Seed localStorage from the page context
        await session.page.evaluate(
          ([k, v]: [string, string]) => localStorage.setItem(k, v),
          ["bl.session.prev.marker", MARKER] as [string, string]
        );
        const obs = await readLocalStorageKeys(session.page, ["bl.session.prev.marker"]);
        expect(obs).toHaveLength(1);
        expect(obs[0]?.key).toBe("bl.session.prev.marker");
        expect(obs[0]?.value).toBe(MARKER);
      });
    } finally {
      await session.close();
    }
  }, 15_000);

  it("returns null for an absent key", async () => {
    const session = await newPage();
    try {
      await withRealOriginPage(session.page, async () => {
        const obs = await readLocalStorageKeys(session.page, ["bl.nonexistent"]);
        expect(obs[0]?.value).toBeNull();
      });
    } finally {
      await session.close();
    }
  }, 15_000);
});

// ─── Resource observer ────────────────────────────────────────────────────────

describe("readResourceState — reader contract", () => {
  it("returns value and timestamp from an injected reader", async () => {
    const obs = await readResourceState(async () => "test-value");
    expect(obs.value).toBe("test-value");
    expect(obs.timestamp).toBeGreaterThan(0);
  });

  it("propagates reader errors (observation failure)", async () => {
    await expect(
      readResourceState(async () => { throw new Error("reader failed"); })
    ).rejects.toThrow("reader failed");
  });
});

// ─── Observation failure → scenario ERROR ─────────────────────────────────────
// When a required observation throws, the caller must catch and produce ERROR.
// This test documents the contract exercised by permission-downgrade.ts.

describe("observation failure — caller must produce ERROR not PASS", () => {
  it("readResourceState rejection is catchable and signals an ERROR condition", async () => {
    let errorCaught: Error | undefined;
    try {
      await readResourceState(async () => { throw new Error("server unreachable"); });
    } catch (err) {
      errorCaught = err instanceof Error ? err : new Error(String(err));
    }
    // Callers that catch this produce ERROR; they must NOT swallow it and produce PASS.
    expect(errorCaught).toBeDefined();
    expect(errorCaught?.message).toBe("server unreachable");
  });
});
