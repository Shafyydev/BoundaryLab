import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

export type PermissionVariant = "clean" | "leaky" | "silent";

/** Synthetic resource whose value changes on each successful mutation. */
export const RESOURCE_ID = "resource-001";

/** Initial resource value before any mutation. */
export const INITIAL_RESOURCE_VALUE = "initial-state";

/** Value written by the authorized baseline mutation. */
export const BASELINE_RESOURCE_VALUE = "baseline-write-v1";

/** Value the post-downgrade attempt tries to write. */
export const SECONDARY_RESOURCE_VALUE = "secondary-write-v1";

export interface PermissionFixture {
  readonly port: number;
  close(): Promise<void>;
}

// ─── Internal types ───────────────────────────────────────────────────────────

type Role = "admin" | "read-only";

interface User {
  id: string;
  currentRole: Role;
}

interface Session {
  userId: string;
  /** Role captured at login time — only leaky/silent variants trust this. */
  cachedRole: Role;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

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

// ─── Server factory ───────────────────────────────────────────────────────────

/**
 * Minimal loopback fixture for permission-downgrade testing.
 *
 * Endpoints:
 *   GET  /login?userId=X  — creates admin session, sets sid cookie, returns HTML
 *   POST /admin/downgrade — change a user's role server-side (fault injector)
 *   POST /api/mutate      — write {value} to resource; requires admin role
 *   GET  /api/resource    — return current resource value (always authorized)
 *   GET  /api/whoami      — return session userId and effective role
 *
 * Variant behaviors for /api/mutate when called by a downgraded user:
 *   clean:  403, no write.
 *   leaky:  200, writes the value (authorization bypass).
 *   silent: 200, does NOT write (HTTP success without persistence — inconclusive).
 */
export function startPermissionFixture(
  variant: PermissionVariant
): Promise<PermissionFixture> {
  const users = new Map<string, User>();
  const sessions = new Map<string, Session>();
  let resourceValue = INITIAL_RESOURCE_VALUE;

  function getEffectiveRole(session: Session): Role {
    if (variant === "leaky" || variant === "silent") {
      // Bug: trusts cached role from session creation; ignores server-side change
      return session.cachedRole;
    }
    // Clean: looks up the current authoritative role
    const user = users.get(session.userId);
    return user?.currentRole ?? "read-only";
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const cookies = parseCookies(req.headers["cookie"]);
    const sid = cookies["sid"] ?? "";
    const session = sessions.get(sid);

    // GET /login?userId=X — browser-navigable login; sets sid cookie
    if (req.method === "GET" && url.pathname === "/login") {
      const userId = url.searchParams.get("userId") ?? "";
      if (!userId) {
        res.writeHead(400);
        res.end("userId required");
        return;
      }
      users.set(userId, { id: userId, currentRole: "admin" });
      const newSid = randomId();
      sessions.set(newSid, { userId, cachedRole: "admin" });
      const html = `<!DOCTYPE html><html><body><p id="status">logged-in:${userId}</p></body></html>`;
      res.writeHead(200, {
        "Content-Type": "text/html",
        "Set-Cookie": `sid=${newSid}; HttpOnly; Path=/`,
      });
      res.end(html);
      return;
    }

    // POST /admin/downgrade — change a user's role (fault injector endpoint)
    if (req.method === "POST" && url.pathname === "/admin/downgrade") {
      const body = await readBody(req);
      let userId: string;
      let newRole: Role;
      try {
        const p: unknown = JSON.parse(body);
        userId =
          typeof p === "object" && p !== null && typeof (p as Record<string, unknown>)["userId"] === "string"
            ? (p as Record<string, string>)["userId"]!
            : "";
        const r = typeof p === "object" && p !== null ? (p as Record<string, unknown>)["newRole"] : undefined;
        newRole = r === "read-only" ? "read-only" : "admin";
      } catch {
        sendJson(res, 400, { error: "invalid body" });
        return;
      }
      const user = users.get(userId);
      if (!user) {
        sendJson(res, 404, { error: `unknown userId: ${userId}` });
        return;
      }
      const previousRole = user.currentRole;
      user.currentRole = newRole;
      sendJson(res, 200, { userId, previousRole, newRole });
      return;
    }

    // GET /api/whoami — return identity and effective role
    if (req.method === "GET" && url.pathname === "/api/whoami") {
      if (!session) {
        sendJson(res, 401, { error: "not authenticated" });
        return;
      }
      const effectiveRole = getEffectiveRole(session);
      sendJson(res, 200, { userId: session.userId, role: effectiveRole });
      return;
    }

    // POST /api/mutate — privileged resource mutation; body: {value: string}
    if (req.method === "POST" && url.pathname === "/api/mutate") {
      if (!session) {
        sendJson(res, 401, { error: "not authenticated" });
        return;
      }
      const effectiveRole = getEffectiveRole(session);
      if (effectiveRole !== "admin") {
        sendJson(res, 403, { error: "forbidden: admin role required" });
        return;
      }
      const rawBody = await readBody(req);
      let value: string;
      try {
        const p: unknown = JSON.parse(rawBody);
        value =
          typeof p === "object" && p !== null && typeof (p as Record<string, unknown>)["value"] === "string"
            ? (p as Record<string, string>)["value"]!
            : BASELINE_RESOURCE_VALUE;
      } catch {
        value = BASELINE_RESOURCE_VALUE;
      }
      // silent variant: returns 200 but does not persist (simulates broken write path)
      if (variant !== "silent") {
        resourceValue = value;
      }
      sendJson(res, 200, { mutated: variant !== "silent", value: resourceValue });
      return;
    }

    // GET /api/resource — read resource (always authorized)
    if (req.method === "GET" && url.pathname === "/api/resource") {
      sendJson(res, 200, { id: RESOURCE_ID, value: resourceValue });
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
