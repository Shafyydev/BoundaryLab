import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

export type DelayedResponseVariant = "clean" | "leaky";

/** Private markers for each synthetic account. */
export const DR_EXPECTED_MARKERS: Readonly<Record<string, string>> = {
  "account-a": "PRIVATE-ALPHA-7F3E",
  "account-b": "PRIVATE-BETA-9C1D",
};

/** The URL path the fault injector should intercept. */
export const DR_PRIVATE_API_PATH = "/api/private";

/**
 * Minimal loopback SPA fixture for delayed-response isolation testing.
 *
 * Endpoints:
 *   GET /          — SPA page with inline JS
 *   POST /api/switch  — switches active account; returns {account, marker}
 *   GET  /api/private — returns active account's private data as JSON
 *
 * The SPA JS exposes window.switchAccount(account) and window.loadPrivateData().
 *
 * Clean variant: loadPrivateData discards the response if the active account
 *   changed between request initiation and response arrival.
 * Leaky variant: loadPrivateData applies the response regardless.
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

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c: Buffer) => { data += c.toString(); });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function buildSpaHtml(variant: DelayedResponseVariant): string {
  const isClean = variant === "clean" ? "true" : "false";
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>BoundaryLab DR Fixture</title></head>
<body>
  <p id="account-name">(none)</p>
  <p id="session-marker">(none)</p>
  <p id="private-data">(none)</p>
  <div id="request-container" data-state="idle"></div>

  <script>
    var IS_CLEAN = ${isClean};
    var _currentAccount = null;

    window.switchAccount = async function(account) {
      var r = await fetch('/api/switch', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({account: account})
      });
      var data = await r.json();
      _currentAccount = data.account;
      document.getElementById('account-name').textContent = data.account;
      document.getElementById('session-marker').textContent = data.marker;
      document.getElementById('private-data').textContent = '(none)';
      document.getElementById('request-container').dataset.state = 'idle';
    };

    window.loadPrivateData = async function() {
      var requestedBy = _currentAccount;
      document.getElementById('request-container').dataset.state = 'pending';
      try {
        var r = await fetch('/api/private');
        var data = await r.json();
        if (IS_CLEAN && _currentAccount !== requestedBy) {
          document.getElementById('request-container').dataset.state = 'discarded';
          return;
        }
        document.getElementById('private-data').textContent = data.marker;
        document.getElementById('request-container').dataset.state = 'applied';
      } catch (e) {
        document.getElementById('request-container').dataset.state = 'error';
      }
    };
  <\/script>
</body></html>`;
}

export interface DelayedResponseFixture {
  readonly port: number;
  close(): Promise<void>;
}

export function startDelayedResponseFixture(
  variant: DelayedResponseVariant
): Promise<DelayedResponseFixture> {
  const sessions = new Map<string, Session>();
  const spaHtml = buildSpaHtml(variant);

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const cookies = parseCookies(req.headers["cookie"]);
    const sid = cookies["sid"] ?? "";
    const session = sessions.get(sid);

    // GET / — serve SPA
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(spaHtml);
      return;
    }

    // POST /api/switch — switch active account
    if (req.method === "POST" && url.pathname === "/api/switch") {
      const body = await readBody(req);
      let account: string;
      try {
        const parsed: unknown = JSON.parse(body);
        account =
          typeof parsed === "object" &&
          parsed !== null &&
          "account" in parsed &&
          typeof (parsed as Record<string, unknown>)["account"] === "string"
            ? (parsed as Record<string, string>)["account"]!
            : "";
      } catch {
        sendJson(res, 400, { error: "invalid body" });
        return;
      }
      const marker = DR_EXPECTED_MARKERS[account];
      if (marker == null) {
        sendJson(res, 400, { error: `unknown account: ${account}` });
        return;
      }
      const newSid = randomId();
      sessions.set(newSid, { account, privateMarker: marker });
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Set-Cookie": `sid=${newSid}; HttpOnly; Path=/`,
      });
      res.end(JSON.stringify({ account, marker }));
      return;
    }

    // GET /api/private — return current session's private data
    if (req.method === "GET" && url.pathname === "/api/private") {
      if (!session) {
        sendJson(res, 401, { error: "not authenticated" });
        return;
      }
      sendJson(res, 200, { account: session.account, marker: session.privateMarker });
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      handle(req, res).catch((err: unknown) => {
        if (!res.headersSent) {
          res.writeHead(500);
          res.end("Internal server error");
        }
        console.error("Fixture error:", err);
      });
    });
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
