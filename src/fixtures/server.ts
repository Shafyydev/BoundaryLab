import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

export type AppVariant = "clean" | "leaky" | "storage-only" | "missing-marker";

/**
 * Declared localStorage keys used by the fixture application.
 * These are the observation targets for the verifier.
 */
export const LS_KEY_CURRENT = "bl.session.marker";
export const LS_KEY_PREV = "bl.session.prev.marker";

/** Known synthetic private markers for each account. */
export const EXPECTED_MARKERS: Readonly<Record<string, string>> = {
  "account-a": "PRIVATE-ALPHA-7F3E",
  "account-b": "PRIVATE-BETA-9C1D",
};

/**
 * Minimal loopback HTTP fixture for account-switch isolation testing.
 *
 * All variants share identical HTML structure and form endpoints so the
 * verifier cannot distinguish them from outside. The lifecycle difference
 * is entirely in how the logout page handles localStorage.
 *
 * Variants:
 *   clean        — clears both localStorage keys on logout
 *   leaky        — saves current marker to prev key on logout; renders prev in DOM on next login
 *   storage-only — saves current marker to prev key on logout; does NOT render it in DOM
 *   missing-marker — omits #private-marker element (tests baseline-error detection)
 */

interface Session {
  account: string;
  privateMarker: string;
}

function parseCookies(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  return Object.fromEntries(
    raw.split(";").map((c) => {
      const eq = c.indexOf("=");
      return eq === -1
        ? [c.trim(), ""]
        : [c.slice(0, eq).trim(), c.slice(eq + 1).trim()];
    })
  );
}

function randomId(): string {
  return Math.random().toString(36).slice(2);
}

/** Escape a value safe for embedding in a JS string literal. */
function jsStr(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function htmlPage(body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>BoundaryLab Fixture</title></head><body>${body}</body></html>`;
}

export interface FixtureServer {
  readonly port: number;
  close(): Promise<void>;
}

export function startFixture(variant: AppVariant): Promise<FixtureServer> {
  const sessions = new Map<string, Session>();

  function loggedInHtml(session: Session): string {
    const marker = session.privateMarker;
    const markerEl =
      variant === "missing-marker"
        ? "" // intentionally absent — tests baseline error detection
        : `<p id="private-marker">${marker}</p>`;

    // JS that runs on the logged-in page:
    // - Writes current marker to bl.session.marker
    // - For leaky variant: reads bl.session.prev.marker and renders #leaked-marker if present
    let script = "";
    if (variant !== "missing-marker") {
      const renderLeak =
        variant === "leaky"
          ? `var prev=localStorage.getItem('${jsStr(LS_KEY_PREV)}');` +
            `if(prev&&prev!=='${jsStr(marker)}'){` +
            `var el=document.createElement('p');el.id='leaked-marker';el.textContent=prev;document.body.appendChild(el);}`
          : ""; // storage-only: prev stays in storage, not rendered to DOM
      script =
        `<script>` +
        `localStorage.setItem('${jsStr(LS_KEY_CURRENT)}','${jsStr(marker)}');` +
        renderLeak +
        `<\/script>`;
    }

    return htmlPage(
      `<p id="status">logged-in</p>` +
        `<p id="account-name">${session.account}</p>` +
        markerEl +
        `<form method="POST" action="/logout">` +
        `<button id="logout-btn" type="submit">Logout</button></form>` +
        script
    );
  }

  function loggedOutHtml(): string {
    // JS that runs on the logged-out page (after logout redirect):
    // clean   — removes both localStorage keys
    // leaky/storage-only — saves current marker to prev key before clearing current
    // missing-marker — same as clean (no leak involved)
    const storageScript =
      variant === "clean" || variant === "missing-marker"
        ? `localStorage.removeItem('${jsStr(LS_KEY_CURRENT)}');` +
          `localStorage.removeItem('${jsStr(LS_KEY_PREV)}');`
        : // leaky / storage-only: preserve marker as "prev" residue
          `var cur=localStorage.getItem('${jsStr(LS_KEY_CURRENT)}');` +
          `if(cur)localStorage.setItem('${jsStr(LS_KEY_PREV)}',cur);` +
          `localStorage.removeItem('${jsStr(LS_KEY_CURRENT)}');`;

    return htmlPage(
      `<p id="status">logged-out</p>` +
        `<form method="POST" action="/login">` +
        `<input name="account" id="account-input" placeholder="account-a or account-b">` +
        `<button id="login-btn" type="submit">Login</button></form>` +
        `<script>${storageScript}<\/script>`
    );
  }

  function handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? "/", "http://localhost");
    const cookies = parseCookies(req.headers["cookie"]);
    const sid = cookies["sid"] ?? "";
    const session = sessions.get(sid);

    // GET / — show current state
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(session != null ? loggedInHtml(session) : loggedOutHtml());
      return;
    }

    // POST /login
    if (req.method === "POST" && url.pathname === "/login") {
      let body = "";
      req.on("data", (c: Buffer) => {
        body += c.toString();
      });
      req.on("end", () => {
        const params = new URLSearchParams(body);
        const account = params.get("account") ?? "";
        const marker = EXPECTED_MARKERS[account];
        if (marker == null) {
          res.writeHead(400, { "Content-Type": "text/html" });
          res.end(htmlPage(`<p id="status">error</p><p>Unknown account</p>`));
          return;
        }
        const newSid = randomId();
        sessions.set(newSid, { account, privateMarker: marker });
        res.writeHead(302, {
          "Set-Cookie": `sid=${newSid}; HttpOnly; Path=/`,
          Location: "/",
        });
        res.end();
      });
      return;
    }

    // POST /logout — respond with inline JS that handles localStorage, then navigates to /
    if (req.method === "POST" && url.pathname === "/logout") {
      if (sid) sessions.delete(sid);
      // Serve a JS-redirect page so the browser can run storage cleanup before navigating
      const redirectHtml =
        `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>` +
        `<script>` +
        (variant === "clean" || variant === "missing-marker"
          ? `localStorage.removeItem('${jsStr(LS_KEY_CURRENT)}');` +
            `localStorage.removeItem('${jsStr(LS_KEY_PREV)}');`
          : `var cur=localStorage.getItem('${jsStr(LS_KEY_CURRENT)}');` +
            `if(cur)localStorage.setItem('${jsStr(LS_KEY_PREV)}',cur);` +
            `localStorage.removeItem('${jsStr(LS_KEY_CURRENT)}');`) +
        `window.location.href='/';` +
        `<\/script></body></html>`;
      res.writeHead(200, {
        "Content-Type": "text/html",
        "Set-Cookie": "sid=; HttpOnly; Path=/; Max-Age=0",
      });
      res.end(redirectHtml);
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer(handle);
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr !== null ? addr.port : 0;
      resolve({
        port,
        close: () =>
          new Promise((res, rej) =>
            server.close((err) => (err ? rej(err) : res()))
          ),
      });
    });
  });
}
