import type { Frame, Page, Route } from "playwright";

/**
 * How the blocked entry was recorded:
 *   "request"    — initial request to an off-origin URL; aborted before any byte is dispatched.
 *   "redirect"   — server returned a 3xx redirect to an off-origin URL; the browser received
 *                  a 403 instead, so the destination server never received the follow-up request.
 *   "navigation" — secondary detection: the browser navigated to an off-origin URL via a redirect
 *                  chain that was not caught by the route handler (post-fact, destination reached).
 */
export type BlockKind = "request" | "redirect" | "navigation";

export interface BlockedRequest {
  readonly url: string;
  readonly timestamp: number;
  readonly kind: BlockKind;
}

export interface OriginGuard {
  readonly blockedRequests: readonly BlockedRequest[];
  uninstall(): void;
}

/**
 * Enforce configured-origin restrictions throughout browser execution.
 *
 * PRIMARY mechanism — route interceptor (true prevention):
 *   For every network request, before it leaves the client:
 *   - If the request URL is off-origin → abort immediately (kind: "request").
 *   - If the request URL is same-origin → fetch without following redirects
 *     (maxRedirects: 0). If the response is a 3xx redirect to an off-origin
 *     Location → respond with HTTP 403 instead (kind: "redirect"). The browser
 *     never sees the redirect instruction, so the destination server receives
 *     zero requests.
 *
 * SECONDARY mechanism — navigation monitor (detection):
 *   framenavigated events on the main frame are monitored as a defensive layer
 *   for any off-origin navigation the route handler did not intercept
 *   (kind: "navigation"). These entries indicate the destination was reached.
 *
 * Both mechanisms populate blockedRequests. The scenario inspects this list
 * and returns ERROR if any entry is present.
 */
export interface OriginGuardOptions {
  /**
   * External origins whose sub-resource requests are aborted silently (loopback
   * boundary is preserved — no request leaves the machine) without recording a
   * violation. Use for CDN or avatar origins the application is known to reference.
   * Main-frame navigation to any external origin — including listed ones — is still
   * detected and recorded by the framenavigated secondary monitor.
   */
  readonly knownExternalOrigins?: readonly string[] | undefined;
}

export function enforceOrigin(
  page: Page,
  allowedBaseUrl: string,
  options?: OriginGuardOptions
): OriginGuard {
  const allowedOrigin = new URL(allowedBaseUrl).origin;
  const knownExternal = new Set((options?.knownExternalOrigins ?? []).map((o) => new URL(o).origin));
  const blocked: BlockedRequest[] = [];

  function record(url: string, kind: BlockKind): void {
    if (!blocked.some((b) => b.url === url && b.kind === kind)) {
      blocked.push({ url, timestamp: Date.now(), kind });
    }
  }

  // ── Primary: route interceptor ────────────────────────────────────────────
  async function routeHandler(route: Route): Promise<void> {
    const url = route.request().url();

    // Check whether this request itself is off-origin.
    let reqOrigin: string;
    try {
      reqOrigin = new URL(url).origin;
    } catch {
      // Non-parseable (data:, about:, …) — pass through
      await route.continue();
      return;
    }

    if (reqOrigin !== allowedOrigin) {
      if (knownExternal.has(reqOrigin)) {
        // Known external origin: abort before any byte leaves the machine
        // (loopback boundary preserved) but do not record as a violation —
        // the application is expected to reference these assets.
        await route.abort("blockedbyclient");
        return;
      }
      // Unknown off-origin request — abort and record as violation.
      record(url, "request");
      await route.abort("blockedbyclient");
      return;
    }

    // Same-origin request — fetch without following redirects so we can
    // inspect the response before the browser acts on it.
    let response: Awaited<ReturnType<typeof route.fetch>>;
    try {
      response = await route.fetch({ maxRedirects: 0 });
    } catch {
      // Network error or server unreachable — let it propagate naturally.
      await route.continue();
      return;
    }

    // Inspect redirect responses for cross-origin Location headers.
    const status = response.status();
    if (status >= 300 && status < 400) {
      const location = response.headers()["location"];
      if (location) {
        let redirectUrl: string;
        try {
          redirectUrl = new URL(location, url).href;
          const redirectOrigin = new URL(redirectUrl).origin;
          if (redirectOrigin !== allowedOrigin) {
            // Cross-origin redirect: replace with 403 so the browser stays
            // on the current page and never dispatches the redirect request.
            record(redirectUrl, "redirect");
            await route.fulfill({
              status: 403,
              contentType: "text/plain",
              body: `BoundaryLab: cross-origin redirect blocked to ${redirectUrl}`,
            });
            return;
          }
        } catch {
          // Unparseable Location — block conservatively.
          record(location, "redirect");
          await route.fulfill({
            status: 403,
            contentType: "text/plain",
            body: `BoundaryLab: cross-origin redirect blocked (unparseable location: ${location})`,
          });
          return;
        }
      }
    }

    // Same-origin response (or same-origin redirect) — deliver as-is.
    await route.fulfill({ response });
  }

  // ── Secondary: navigation monitor (defensive detection) ──────────────────
  function navigationHandler(frame: Frame): void {
    if (frame !== page.mainFrame()) return;
    const url = frame.url();
    if (!url || url === "about:blank" || url.startsWith("chrome-")) return;
    try {
      const origin = new URL(url).origin;
      if (origin !== allowedOrigin) {
        record(url, "navigation");
      }
    } catch {
      // Ignore unparseable URLs
    }
  }

  page.route("**", routeHandler);
  page.on("framenavigated", navigationHandler);

  return {
    get blockedRequests(): readonly BlockedRequest[] {
      return blocked;
    },
    uninstall(): void {
      void page.unroute("**", routeHandler);
      page.off("framenavigated", navigationHandler);
    },
  };
}
