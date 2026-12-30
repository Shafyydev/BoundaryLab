import type { Page, Route } from "playwright";

/**
 * A held network response — the genuine server response has been fetched and
 * is being held in the route handler (which is suspended, waiting for release).
 *
 * Explicit Promise-based synchronization — no arbitrary sleeps.
 */
export interface HeldResponse {
  /** Resolves when the genuine server response is captured and the route is held. */
  readonly captured: Promise<void>;
  /** Releases the held response to the browser. Only call after captured resolves. */
  release(): Promise<void>;
  /** Removes the route interceptor and signals any pending handler to abort. */
  uninstall(): Promise<void>;
}

/**
 * Intercepts the first HTTP request matching urlPattern, fetches the genuine
 * server response, and suspends delivery until release() is called.
 *
 * The route handler stays open (does not return) until release() or uninstall()
 * is called, satisfying Playwright's requirement that every intercepted request
 * be fulfilled, continued, or aborted.
 */
export async function interceptAndHold(
  page: Page,
  urlPattern: string | RegExp,
  captureTimeoutMs = 10_000
): Promise<HeldResponse> {
  let resolveCaptured!: () => void;
  let rejectCaptured!: (err: Error) => void;
  let resolveRelease!: () => void;

  const capturedPromise = new Promise<void>((resolve, reject) => {
    resolveCaptured = resolve;
    rejectCaptured = reject;
  });

  // releaseSignal is what the route handler awaits before calling route.fulfill().
  // Resolved by release() or uninstall().
  const releaseSignal = new Promise<void>((r) => {
    resolveRelease = r;
  });

  let handled = false;
  let installed = true;

  async function handler(route: Route): Promise<void> {
    // Only intercept the first matching request; pass subsequent ones through.
    if (handled) {
      await route.continue();
      return;
    }
    handled = true;
    try {
      const response = await route.fetch();
      resolveCaptured();
      // Suspend here — keep the route open until release() or uninstall()
      await releaseSignal;
      await route.fulfill({ response });
    } catch (err: unknown) {
      rejectCaptured(err instanceof Error ? err : new Error(String(err)));
      await route.abort().catch(() => undefined);
    }
  }

  await page.route(urlPattern, handler);

  const captureTimeoutError = new Promise<void>((_, reject) =>
    setTimeout(
      () => reject(new Error(`interceptAndHold: response not captured within ${captureTimeoutMs}ms`)),
      captureTimeoutMs
    )
  );

  return {
    captured: Promise.race([capturedPromise, captureTimeoutError]),

    async release(): Promise<void> {
      resolveRelease();
    },

    async uninstall(): Promise<void> {
      if (!installed) return;
      installed = false;
      // Signal any suspended handler so it can call route.fulfill/abort and return.
      resolveRelease();
      await page.unroute(urlPattern, handler).catch(() => undefined);
    },
  };
}
