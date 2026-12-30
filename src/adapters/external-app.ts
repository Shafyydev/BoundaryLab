import type { Page } from "playwright";
import type { ExternalAppConfig } from "../config/types.js";

const DEFAULT_NAV_MS = 10_000;
const DEFAULT_INT_MS = 5_000;

export interface LoginResult {
  readonly success: boolean;
  readonly displayedIdentity: string | null;
}

export async function loginToApp(
  page: Page,
  config: ExternalAppConfig,
  identity: string,
  password: string
): Promise<LoginResult> {
  const navMs = config.timeouts?.navigationMs ?? DEFAULT_NAV_MS;
  const intMs = config.timeouts?.interactionMs ?? DEFAULT_INT_MS;
  const loginUrl = `${config.targetBaseUrl}${config.urls.loginPath}`;

  await page.goto(loginUrl, { timeout: navMs });
  await page.fill(config.selectors.loginUsernameInput, identity, { timeout: intMs });
  await page.fill(config.selectors.loginPasswordInput, password, { timeout: intMs });
  await page.click(config.selectors.loginSubmitButton, { timeout: intMs });

  if (config.urls.loggedInPath !== undefined) {
    const loggedInPath = config.urls.loggedInPath;
    await page.waitForURL((u) => u.pathname === loggedInPath, { timeout: navMs });
  } else {
    const loginPath = config.urls.loginPath;
    await page.waitForURL((u) => u.pathname !== loginPath, { timeout: navMs });
  }

  const el = page.locator(config.selectors.accountIdentityDisplay);
  const rawText = (await el.count()) > 0 ? await el.textContent() : null;
  const displayedIdentity = rawText != null ? rawText.trim() : null;
  return { success: displayedIdentity === identity, displayedIdentity };
}

export async function logoutFromApp(
  page: Page,
  config: ExternalAppConfig
): Promise<void> {
  const intMs = config.timeouts?.interactionMs ?? DEFAULT_INT_MS;
  const navMs = config.timeouts?.navigationMs ?? DEFAULT_NAV_MS;
  const loginPath = config.urls.loginPath;

  const loginPathname = new URL(loginPath, "http://placeholder").pathname;
  await page.click(config.selectors.logoutButton, { timeout: intMs });
  await page.waitForURL((u) => u.pathname === loginPathname, { timeout: navMs });
}
