import { chromium, type Browser, type Page } from "playwright";
import type { AdapterConfig } from "../core/types.js";

export interface BrowserSession {
  page: Page;
  close(): Promise<void>;
}

/** Opens a fresh Chromium browser with a blank context. */
export async function openBrowser(
  config: Pick<AdapterConfig, "headless">
): Promise<{ browser: Browser; newSession: () => Promise<BrowserSession> }> {
  const browser = await chromium.launch({ headless: config.headless });

  async function newSession(): Promise<BrowserSession> {
    const context = await browser.newContext();
    const page = await context.newPage();
    return {
      page,
      close: () => context.close(),
    };
  }

  return { browser, newSession };
}
