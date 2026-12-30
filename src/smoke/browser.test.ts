/**
 * Browser smoke test: launches Chromium, navigates to a local data URI,
 * verifies that content is rendered correctly, then closes.
 *
 * Uses raw Playwright (not @playwright/test) so it runs under Vitest.
 */
import { describe, it, expect, afterAll } from "vitest";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser | undefined;

afterAll(async () => {
  if (browser) {
    await browser.close();
  }
});

describe("browser smoke test", () => {
  it("launches Chromium and renders a local data URI page", async () => {
    browser = await chromium.launch({ headless: true });
    const page: Page = await browser.newPage();

    const html = `<!DOCTYPE html>
<html>
  <head><title>BoundaryLab Smoke</title></head>
  <body><h1 id="heading">BoundaryLab OK</h1></body>
</html>`;

    await page.goto(`data:text/html,${encodeURIComponent(html)}`);

    const title = await page.title();
    expect(title).toBe("BoundaryLab Smoke");

    const heading = await page.locator("#heading").textContent();
    expect(heading).toBe("BoundaryLab OK");

    await page.close();
  }, 30_000);
});
