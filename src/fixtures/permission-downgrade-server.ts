import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

export type PermissionVariant = "clean" | "leaky";

/** Synthetic resource whose value changes on each successful mutation. */
export const RESOURCE_ID = "resource-001";

/** Initial resource value before any mutation. */
export const INITIAL_RESOURCE_VALUE = "initial-state";

/** Value written by a successful privileged mutation. */
export const MUTATED_RESOURCE_VALUE = "mutated-by-admin";

export interface PermissionFixture {
  readonly port: number;
  /** Creates a privileged session and returns its cookie string. */
  createAdminSession(userId: string): Promise<string>;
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
  /** Role captured at login time — only leaky variant trusts this. */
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
 *   POST /internal/session   — create a session for a userId (used by createAdminSession)
 *   POST /admin/downgrade    — change a user's role server-side (the fault injector)
 *   POST /api/mutate         — write MUTATED_RESOURCE_VALUE; requires admin role
 *   GET  /api/resource       — return current resource value (always authorized)
 *   GET  /api/whoami         — return session userId and effective role
 *
 * Clean variant: /api/mutate checks the user's current role in the DB.
 * Leaky variant: /api/mutate trusts the role embedded in the session at login time.
 */
export function startPermissionFixture(
  variant: PermissionVariant
): Promise<PermissionFixture> {
  const users = new Map<string, User>();
  const sessions = new Map<string, Session>();
  let resourceValue = INITIAL_RESOURCE_VALUE;

  function getEffectiveRole(session: Session): Role {
    if (variant === "leaky") {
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

    // POST /internal/session — create session (used by createAdminSession helper)
    if (req.method === "POST" && url.pathname === "/internal/session") {
      const body = await readBody(req);
      let userId: string;
      let role: Role;
      try {
        const p: unknown = JSON.parse(body);
        userId =
          typeof p === "object" && p !== null && typeof (p as Record<string, unknown>)["userId"] === "string"
            ? (p as Record<string, string>)["userId"]!
            : "";
        const r = typeof p === "object" && p !== null ? (p as Record<string, unknown>)["role"] : undefined;
        role = r === "read-only" ? "read-only" : "admin";
      } catch {
        sendJson(res, 400, { error: "invalid body" });
        return;
      }
      if (!userId) {
        sendJson(res, 400, { error: "userId required" });
        return;
      }
      users.set(userId, { id: userId, currentRole: role });
      const newSid = randomId();
      sessions.set(newSid, { userId, cachedRole: role });
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Set-Cookie": `sid=${newSid}; HttpOnly; Path=/`,
      });
      res.end(JSON.stringify({ userId, role }));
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

    // POST /api/mutate — privileged resource mutation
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
      resourceValue = MUTATED_RESOURCE_VALUE;
      sendJson(res, 200, { mutated: true, value: resourceValue });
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

      const baseUrl = `http://127.0.0.1:${port}`;

      resolve({
        port,
        async createAdminSession(userId: string): Promise<string> {
          const r = await fetch(`${baseUrl}/internal/session`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId, role: "admin" }),
          });
          if (!r.ok) throw new Error(`createAdminSession failed: ${r.status}`);
          // Extract Set-Cookie header to get the sid cookie string
          const setCookie = r.headers.get("set-cookie") ?? "";
          // Return just "sid=<value>" without flags
          const match = /^(sid=[^;]+)/.exec(setCookie);
          if (!match) throw new Error("createAdminSession: no sid cookie in response");
          return match[1]!;
        },
        close: () =>
          new Promise((res, rej) =>
            server.close((err) => (err ? rej(err) : res()))
          ),
      });
    });
  });
}
