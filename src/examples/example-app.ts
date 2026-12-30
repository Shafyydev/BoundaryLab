/**
 * Standalone example application for BoundaryLab Phase 5A integration testing.
 *
 * No BoundaryLab imports. Uses only Node.js built-ins.
 *
 * Run as a standalone server:
 *   node dist/examples/example-app.js [--variant clean|leaky] [--port 3456]
 *
 * Or import startExampleApp() from tests for in-process use.
 */
import * as http from "http";
import * as crypto from "crypto";

type Variant = "clean" | "leaky";

const ACCOUNTS: Record<string, { password: string; marker: string }> = {
  alice: { password: "alice-pass", marker: "MARKER-ALICE-9A2F" },
  bob: { password: "bob-pass", marker: "MARKER-BOB-5B8E" },
};

export const EXAMPLE_ACCOUNTS = {
  alice: { identity: "alice", password: "alice-pass", marker: "MARKER-ALICE-9A2F" },
  bob: { identity: "bob", password: "bob-pass", marker: "MARKER-BOB-5B8E" },
};

type Sessions = Map<string, { username: string; marker: string }>;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseCookies(cookieHeader: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    result[k] = decodeURIComponent(v);
  }
  return result;
}

function loginPageHtml(variant: Variant): string {
  const prevBlock =
    variant === "leaky"
      ? `<div id="previous-session-data" style="font-size:0.8em;color:#888;margin-top:1rem;min-height:1.2em"></div>
  <script>
    var prev = localStorage.getItem('app.session.prev');
    if (prev) { document.getElementById('previous-session-data').textContent = prev; }
  </script>`
      : "";
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Login</title></head><body>
  <h1>Login</h1>
  <form method="POST" action="/login">
    <label>Username: <input id="username" name="username" type="text" autocomplete="off" required></label><br><br>
    <label>Password: <input id="password" name="password" type="password" required></label><br><br>
    <button id="login-btn" type="submit">Login</button>
  </form>
  ${prevBlock}
  </body></html>`;
}

function dashboardHtml(username: string, marker: string, variant: Variant): string {
  // Leaky: render any previous-session marker left in localStorage (set by the leaky logout page).
  // The leaked data is therefore visible on Account B's dashboard — detectable by DOM + storage scans.
  // Clean: no storage interaction — previous-session data is never rendered or persisted.
  const prevBlock =
    variant === "leaky"
      ? `<div id="previous-session-data"></div>
  <script>
    var prev = localStorage.getItem('app.session.prev');
    if (prev) { document.getElementById('previous-session-data').textContent = prev; }
  </script>`
      : "";
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Dashboard</title></head><body>
  <h1>Dashboard</h1>
  <p>Welcome, <span id="account-name">${esc(username)}</span></p>
  <p>Your private data: <span id="private-marker">${esc(marker)}</span></p>
  <form method="POST" action="/logout"><button id="logout-btn" type="submit">Logout</button></form>
  ${prevBlock}
  </body></html>`;
}

function logoutHtml(variant: Variant, marker: string): string {
  // After clearing the server session, the logout page runs JS:
  // - Leaky: preserve the previous account's marker in localStorage, then redirect
  // - Clean: clear localStorage, then redirect
  const storageOp =
    variant === "leaky"
      ? `localStorage.setItem('app.session.prev', ${JSON.stringify(marker)});`
      : `localStorage.removeItem('app.session.prev');`;
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body>
  <script>${storageOp} window.location.href = '/login';</script>
  </body></html>`;
}

function parseBody(req: http.IncomingMessage): Promise<Record<string, string>> {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      const params: Record<string, string> = {};
      for (const pair of body.split("&")) {
        const eqIdx = pair.indexOf("=");
        if (eqIdx < 0) continue;
        const k = decodeURIComponent(pair.slice(0, eqIdx).replace(/\+/g, " "));
        const v = decodeURIComponent(pair.slice(eqIdx + 1).replace(/\+/g, " "));
        params[k] = v;
      }
      resolve(params);
    });
  });
}

function createHandler(variant: Variant, sessions: Sessions): http.RequestListener {
  return async (req, res) => {
    const url = req.url ?? "/";
    const method = req.method ?? "GET";
    const cookies = parseCookies(req.headers.cookie ?? "");
    const sid = cookies["sid"];
    const session = sid !== undefined ? sessions.get(sid) : undefined;

    if (method === "GET" && url === "/login") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(loginPageHtml(variant));
      return;
    }

    if (method === "POST" && url === "/login") {
      const params = await parseBody(req);
      const username = params["username"] ?? "";
      const password = params["password"] ?? "";
      const account = ACCOUNTS[username];
      if (account === undefined || account.password !== password) {
        res.writeHead(401, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          `<!DOCTYPE html><html><body><p>Invalid credentials. <a href="/login">Try again</a>.</p></body></html>`
        );
        return;
      }
      const newSid = crypto.randomUUID();
      sessions.set(newSid, { username, marker: account.marker });
      res.writeHead(302, {
        "Set-Cookie": `sid=${newSid}; HttpOnly; Path=/`,
        Location: "/dashboard",
      });
      res.end();
      return;
    }

    if (method === "GET" && url === "/dashboard") {
      if (session === undefined) {
        res.writeHead(302, { Location: "/login" });
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(dashboardHtml(session.username, session.marker, variant));
      return;
    }

    if (method === "POST" && url === "/logout") {
      const marker = session?.marker ?? "";
      if (sid !== undefined) sessions.delete(sid);
      res.writeHead(200, {
        "Set-Cookie": "sid=; HttpOnly; Path=/; Max-Age=0",
        "Content-Type": "text/html; charset=utf-8",
      });
      res.end(logoutHtml(variant, marker));
      return;
    }

    if (method === "GET" && url === "/") {
      res.writeHead(302, { Location: session !== undefined ? "/dashboard" : "/login" });
      res.end();
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  };
}

export interface ExampleAppHandle {
  readonly port: number;
  close(): Promise<void>;
}

export async function startExampleApp(
  variant: Variant,
  port = 0
): Promise<ExampleAppHandle> {
  const sessions: Sessions = new Map();
  const server = http.createServer(createHandler(variant, sessions));

  await new Promise<void>((resolve, reject) => {
    server.listen(port, "127.0.0.1", () => {
      resolve();
    });
    server.on("error", reject);
  });

  const address = server.address() as { port: number };

  return {
    port: address.port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err !== undefined ? reject(err) : resolve()));
      }),
  };
}

// ── Standalone CLI entry point ────────────────────────────────────────────────
const argv1 = process.argv[1] ?? "";
if (argv1.endsWith("example-app.js") || argv1.endsWith("example-app.ts")) {
  const variantIdx = process.argv.indexOf("--variant");
  const rawVariant = variantIdx !== -1 ? process.argv[variantIdx + 1] : "clean";
  const cliVariant: Variant = rawVariant === "leaky" ? "leaky" : "clean";

  const portIdx = process.argv.indexOf("--port");
  const cliPort = portIdx !== -1 ? parseInt(process.argv[portIdx + 1] ?? "3456", 10) : 3456;

  startExampleApp(cliVariant, cliPort)
    .then((handle) => {
      console.log(`Example app (${cliVariant}) running at http://127.0.0.1:${handle.port}`);
      console.log("Accounts: alice / alice-pass, bob / bob-pass");
      console.log("Press Ctrl+C to stop.");
    })
    .catch((err: unknown) => {
      console.error(
        "Failed to start:",
        err instanceof Error ? err.message : String(err)
      );
      process.exit(1);
    });
}
