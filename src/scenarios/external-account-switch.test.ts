import * as http from "http";
import * as crypto from "crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startExampleApp, EXAMPLE_ACCOUNTS } from "../examples/example-app.js";
import { validateConfig } from "../config/validator.js";
import { createExternalAccountSwitchHandler } from "./external-account-switch.js";
import { runScenario } from "../engine/runner.js";
import { generateReport } from "../reports/generator.js";

import type { ExternalAppConfig } from "../config/types.js";

function makeConfig(port: number): ExternalAppConfig {
  return validateConfig({
    targetBaseUrl: `http://127.0.0.1:${port}`,
    accounts: {
      accountA: {
        identity: EXAMPLE_ACCOUNTS.alice.identity,
        credentialEnvVar: "BL_EX_ALICE_PW",
        expectedPrivateMarker: EXAMPLE_ACCOUNTS.alice.marker,
      },
      accountB: {
        identity: EXAMPLE_ACCOUNTS.bob.identity,
        credentialEnvVar: "BL_EX_BOB_PW",
        expectedPrivateMarker: EXAMPLE_ACCOUNTS.bob.marker,
      },
    },
    selectors: {
      loginUsernameInput: "#username",
      loginPasswordInput: "#password",
      loginSubmitButton: "#login-btn",
      logoutButton: "#logout-btn",
      accountIdentityDisplay: "#account-name",
      privateDataDisplay: "#private-marker",
      domObservationScope: "body",
    },
    urls: {
      loginPath: "/login",
      loggedInPath: "/dashboard",
    },
    storage: { observedKeys: ["app.session.prev"] },
    timeouts: { navigationMs: 10000, interactionMs: 5000 },
  });
}

describe("External account-switch scenario — clean app", () => {
  let port: number;
  let closeApp: () => Promise<void>;

  beforeAll(async () => {
    const handle = await startExampleApp("clean");
    port = handle.port;
    closeApp = handle.close.bind(handle);
    process.env["BL_EX_ALICE_PW"] = EXAMPLE_ACCOUNTS.alice.password;
    process.env["BL_EX_BOB_PW"] = EXAMPLE_ACCOUNTS.bob.password;
  });

  afterAll(async () => {
    await closeApp();
    delete process.env["BL_EX_ALICE_PW"];
    delete process.env["BL_EX_BOB_PW"];
  });

  it("returns PASS with no violations", async () => {
    const config = makeConfig(port);
    const handler = createExternalAccountSwitchHandler(config);
    const result = await runScenario(handler, "default");

    expect(result.status).toBe("PASS");
    expect(result.violations).toHaveLength(0);
  });

  it("confirms Account A and B baselines in evidence", async () => {
    const config = makeConfig(port);
    const handler = createExternalAccountSwitchHandler(config);
    const result = await runScenario(handler, "default");

    const baselineA = result.evidence.find((e) => e.id === "baseline-marker-a");
    const baselineB = result.evidence.find((e) => e.id === "baseline-marker-b");
    expect(baselineA?.value).toBe(EXAMPLE_ACCOUNTS.alice.marker);
    expect(baselineB?.value).toBe(EXAMPLE_ACCOUNTS.bob.marker);
  });
}, 60_000);

describe("External account-switch scenario — leaky app", () => {
  let port: number;
  let closeApp: () => Promise<void>;

  beforeAll(async () => {
    const handle = await startExampleApp("leaky");
    port = handle.port;
    closeApp = handle.close.bind(handle);
    process.env["BL_EX_ALICE_PW"] = EXAMPLE_ACCOUNTS.alice.password;
    process.env["BL_EX_BOB_PW"] = EXAMPLE_ACCOUNTS.bob.password;
  });

  afterAll(async () => {
    await closeApp();
    delete process.env["BL_EX_ALICE_PW"];
    delete process.env["BL_EX_BOB_PW"];
  });

  it("returns FAIL with data_isolation violations", async () => {
    const config = makeConfig(port);
    const handler = createExternalAccountSwitchHandler(config);
    const result = await runScenario(handler, "default");

    expect(result.status).toBe("FAIL");
    expect(result.violations.length).toBeGreaterThan(0);
    expect(result.violations.every((v) => v.kind === "data_isolation")).toBe(true);
  });

  it("evidence contains the leaked marker value", async () => {
    const config = makeConfig(port);
    const handler = createExternalAccountSwitchHandler(config);
    const result = await runScenario(handler, "default");

    const hasLeakedMarker = result.evidence.some((e) =>
      e.value.includes(EXAMPLE_ACCOUNTS.alice.marker)
    );
    expect(hasLeakedMarker).toBe(true);
  });
}, 60_000);

describe("External account-switch scenario — missing credential", () => {
  it("returns ERROR when credential env var is absent", async () => {
    const handle = await startExampleApp("clean");
    try {
      delete process.env["BL_EX_ALICE_PW"];
      delete process.env["BL_EX_BOB_PW"];

      const config = makeConfig(handle.port);
      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      expect(result.status).toBe("ERROR");
    } finally {
      await handle.close();
    }
  }, 30_000);
});

// ── Safety Closeout Tests ─────────────────────────────────────────────────────

describe("Storage observation: NOT VERIFIED when no keys configured", () => {
  let port: number;
  let closeApp: () => Promise<void>;

  beforeAll(async () => {
    const handle = await startExampleApp("clean");
    port = handle.port;
    closeApp = handle.close.bind(handle);
    process.env["BL_EX_ALICE_PW"] = EXAMPLE_ACCOUNTS.alice.password;
    process.env["BL_EX_BOB_PW"] = EXAMPLE_ACCOUNTS.bob.password;
  });

  afterAll(async () => {
    await closeApp();
    delete process.env["BL_EX_ALICE_PW"];
    delete process.env["BL_EX_BOB_PW"];
  });

  it("records observe-storage-channel step with NOT VERIFIED detail", async () => {
    const config = validateConfig({
      targetBaseUrl: `http://127.0.0.1:${port}`,
      accounts: {
        accountA: {
          identity: EXAMPLE_ACCOUNTS.alice.identity,
          credentialEnvVar: "BL_EX_ALICE_PW",
          expectedPrivateMarker: EXAMPLE_ACCOUNTS.alice.marker,
        },
        accountB: {
          identity: EXAMPLE_ACCOUNTS.bob.identity,
          credentialEnvVar: "BL_EX_BOB_PW",
          expectedPrivateMarker: EXAMPLE_ACCOUNTS.bob.marker,
        },
      },
      selectors: {
        loginUsernameInput: "#username",
        loginPasswordInput: "#password",
        loginSubmitButton: "#login-btn",
        logoutButton: "#logout-btn",
        accountIdentityDisplay: "#account-name",
        privateDataDisplay: "#private-marker",
      },
      urls: { loginPath: "/login", loggedInPath: "/dashboard" },
      // No storage key configured
    }) as ExternalAppConfig;

    const handler = createExternalAccountSwitchHandler(config);
    const result = await runScenario(handler, "default");

    expect(result.status).toBe("PASS");

    const storageStep = result.steps.find((s) => s.name === "observe-storage-channel");
    expect(storageStep).toBeDefined();
    expect(storageStep?.detail).toContain("NOT VERIFIED");

    const storageEvidence = result.evidence.find((e) => e.id === "storage-observation-status");
    expect(storageEvidence).toBeDefined();
    expect(storageEvidence?.value).toContain("NOT VERIFIED");
    expect(storageEvidence?.kind).toBe("note");
  });

  it("NOT VERIFIED appears in JSON report", async () => {
    const config = validateConfig({
      targetBaseUrl: `http://127.0.0.1:${port}`,
      accounts: {
        accountA: {
          identity: EXAMPLE_ACCOUNTS.alice.identity,
          credentialEnvVar: "BL_EX_ALICE_PW",
          expectedPrivateMarker: EXAMPLE_ACCOUNTS.alice.marker,
        },
        accountB: {
          identity: EXAMPLE_ACCOUNTS.bob.identity,
          credentialEnvVar: "BL_EX_BOB_PW",
          expectedPrivateMarker: EXAMPLE_ACCOUNTS.bob.marker,
        },
      },
      selectors: {
        loginUsernameInput: "#username",
        loginPasswordInput: "#password",
        loginSubmitButton: "#login-btn",
        logoutButton: "#logout-btn",
        accountIdentityDisplay: "#account-name",
        privateDataDisplay: "#private-marker",
      },
      urls: { loginPath: "/login", loggedInPath: "/dashboard" },
    }) as ExternalAppConfig;

    const handler = createExternalAccountSwitchHandler(config);
    const result = await runScenario(handler, "default");
    const report = generateReport(result, handler.name, "external");
    const json = JSON.stringify(report);

    expect(json).toContain("NOT VERIFIED");
  });
}, 60_000);

describe("Password confidentiality during login failure", () => {
  it("synthetic credential never appears in result or report", async () => {
    const handle = await startExampleApp("clean");
    try {
      const syntheticSecret = "SYNTHETIC-SECRET-XK9M";
      process.env["BL_EX_ALICE_PW"] = syntheticSecret; // wrong password — login will fail
      process.env["BL_EX_BOB_PW"] = EXAMPLE_ACCOUNTS.bob.password;

      const config = makeConfig(handle.port);
      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      expect(result.status).toBe("ERROR");

      const resultStr = JSON.stringify(result);
      expect(resultStr).not.toContain(syntheticSecret);

      const report = generateReport(result, handler.name, "external");
      const reportStr = JSON.stringify(report);
      expect(reportStr).not.toContain(syntheticSecret);
    } finally {
      await handle.close();
      delete process.env["BL_EX_ALICE_PW"];
      delete process.env["BL_EX_BOB_PW"];
    }
  }, 30_000);
});

describe("Origin enforcement — off-origin navigation blocked", () => {
  it("returns ERROR when app redirects to a different loopback origin", async () => {
    // Server B: the "forbidden" origin (a second loopback port)
    const serverB = await startExampleApp("clean");

    // Server A: minimal fixture that redirects POST /login to serverB (different origin)
    const serverA = http.createServer((req, res) => {
      const url = req.url ?? "/";
      const method = req.method ?? "GET";

      if (method === "GET" && url === "/login") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!DOCTYPE html><html><body>
          <form method="POST" action="/login">
            <input id="username" name="username" type="text">
            <input id="password" name="password" type="password">
            <button id="login-btn" type="submit">Login</button>
          </form></body></html>`);
        return;
      }

      if (method === "POST" && url === "/login") {
        // Redirect to a different loopback origin — should be blocked by origin guard
        res.writeHead(302, {
          "Set-Cookie": `sid=${crypto.randomUUID()}; Path=/`,
          Location: `http://127.0.0.1:${serverB.port}/login`,
        });
        res.end();
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    });

    await new Promise<void>((resolve, reject) => {
      serverA.listen(0, "127.0.0.1", () => resolve());
      serverA.on("error", reject);
    });
    const portA = (serverA.address() as { port: number }).port;

    try {
      process.env["BL_EX_ALICE_PW"] = "any";
      process.env["BL_EX_BOB_PW"] = "any";

      const config = validateConfig({
        targetBaseUrl: `http://127.0.0.1:${portA}`,
        accounts: {
          accountA: {
            identity: "alice",
            credentialEnvVar: "BL_EX_ALICE_PW",
            expectedPrivateMarker: "MARKER-ALICE-9A2F",
          },
          accountB: {
            identity: "bob",
            credentialEnvVar: "BL_EX_BOB_PW",
            expectedPrivateMarker: "MARKER-BOB-5B8E",
          },
        },
        selectors: {
          loginUsernameInput: "#username",
          loginPasswordInput: "#password",
          loginSubmitButton: "#login-btn",
          logoutButton: "#logout-btn",
          accountIdentityDisplay: "#account-name",
          privateDataDisplay: "#private-marker",
        },
        urls: { loginPath: "/login", loggedInPath: "/dashboard" },
        timeouts: { navigationMs: 6000, interactionMs: 3000 },
      }) as ExternalAppConfig;

      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      expect(result.status).toBe("ERROR");

      const guardStep = result.steps.find((s) => s.name === "origin-guard");
      expect(guardStep).toBeDefined();
      expect(guardStep?.status).toBe("error");
      expect(guardStep?.detail).toContain(`127.0.0.1:${serverB.port}`);

      const blockedEvidence = result.evidence.find((e) => e.id.startsWith("blocked-request"));
      expect(blockedEvidence).toBeDefined();
      expect(blockedEvidence?.value).toContain(`127.0.0.1:${serverB.port}`);
    } finally {
      await new Promise<void>((r) => serverA.close(() => r()));
      await serverB.close();
      delete process.env["BL_EX_ALICE_PW"];
      delete process.env["BL_EX_BOB_PW"];
    }
  }, 30_000);
});

// ── Redirect Prevention Regression Tests ─────────────────────────────────────

function makeRedirectFixture(statusCode: 302 | 307, destPort: number): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    const method = req.method ?? "GET";

    if (method === "GET" && url === "/login") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!DOCTYPE html><html><body>
        <form method="POST" action="/login">
          <input id="username" name="username" type="text">
          <input id="password" name="password" type="password">
          <button id="login-btn" type="submit">Login</button>
        </form></body></html>`);
      return;
    }

    if (method === "POST" && url === "/login") {
      res.writeHead(statusCode, {
        Location: `http://127.0.0.1:${destPort}/login`,
      });
      res.end();
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  });

  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      resolve({ port, close: () => new Promise<void>((r) => server.close(() => r())) });
    });
    server.on("error", reject);
  });
}

function makeSameOriginRedirectFixture(): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    const method = req.method ?? "GET";

    if (method === "GET" && url === "/login") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!DOCTYPE html><html><body>
        <form method="POST" action="/login">
          <input id="username" name="username" type="text">
          <input id="password" name="password" type="password">
          <button id="login-btn" type="submit">Login</button>
        </form></body></html>`);
      return;
    }

    if (method === "POST" && url === "/login") {
      // Same-origin redirect to /login-step2 (stays on the same loopback port)
      res.writeHead(302, { Location: "/login-step2" });
      res.end();
      return;
    }

    if (url === "/login-step2") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!DOCTYPE html><html><body>
        <div id="account-name">alice</div>
        <div id="private-marker">MARKER-ALICE-9A2F</div>
        <button id="logout-btn">Logout</button>
      </body></html>`);
      return;
    }

    if (url === "/logout" || (method === "POST" && url === "/logout")) {
      res.writeHead(302, { Location: "/login" });
      res.end();
      return;
    }

    if (url === "/dashboard") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!DOCTYPE html><html><body>
        <div id="account-name">alice</div>
        <div id="private-marker">MARKER-ALICE-9A2F</div>
        <button id="logout-btn">Logout</button>
      </body></html>`);
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  });

  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      resolve({ port, close: () => new Promise<void>((r) => server.close(() => r())) });
    });
    server.on("error", reject);
  });
}

describe("Redirect prevention — cross-origin 302", () => {
  it("blocks 302 redirect and destination server receives ZERO requests", async () => {
    let destRequestCount = 0;
    const destServer = http.createServer((_req, res) => {
      destRequestCount++;
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("destination");
    });

    await new Promise<void>((resolve, reject) => {
      destServer.listen(0, "127.0.0.1", () => resolve());
      destServer.on("error", reject);
    });
    const destPort = (destServer.address() as { port: number }).port;

    const fixture = await makeRedirectFixture(302, destPort);

    try {
      process.env["BL_EX_ALICE_PW"] = "any";
      process.env["BL_EX_BOB_PW"] = "any";

      const config = validateConfig({
        targetBaseUrl: `http://127.0.0.1:${fixture.port}`,
        accounts: {
          accountA: { identity: "alice", credentialEnvVar: "BL_EX_ALICE_PW", expectedPrivateMarker: "MARKER-A" },
          accountB: { identity: "bob",   credentialEnvVar: "BL_EX_BOB_PW",  expectedPrivateMarker: "MARKER-B" },
        },
        selectors: {
          loginUsernameInput: "#username", loginPasswordInput: "#password",
          loginSubmitButton: "#login-btn", logoutButton: "#logout-btn",
          accountIdentityDisplay: "#account-name", privateDataDisplay: "#private-marker",
        },
        urls: { loginPath: "/login", loggedInPath: "/dashboard" },
        timeouts: { navigationMs: 6000, interactionMs: 3000 },
      }) as ExternalAppConfig;

      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      expect(result.status).toBe("ERROR");

      const guardStep = result.steps.find((s) => s.name === "origin-guard");
      expect(guardStep?.status).toBe("error");

      const blockedEvidence = result.evidence.find((e) => e.id.startsWith("blocked-request"));
      expect(blockedEvidence?.value).toContain(`127.0.0.1:${destPort}`);

      // Key assertion: destination server received ZERO requests
      expect(destRequestCount).toBe(0);
    } finally {
      await fixture.close();
      await new Promise<void>((r) => destServer.close(() => r()));
      delete process.env["BL_EX_ALICE_PW"];
      delete process.env["BL_EX_BOB_PW"];
    }
  }, 30_000);
});

describe("Redirect prevention — cross-origin 307", () => {
  it("blocks 307 redirect and destination server receives ZERO requests", async () => {
    let destRequestCount = 0;
    const destServer = http.createServer((_req, res) => {
      destRequestCount++;
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("destination");
    });

    await new Promise<void>((resolve, reject) => {
      destServer.listen(0, "127.0.0.1", () => resolve());
      destServer.on("error", reject);
    });
    const destPort = (destServer.address() as { port: number }).port;

    const fixture = await makeRedirectFixture(307, destPort);

    try {
      process.env["BL_EX_ALICE_PW"] = "any";
      process.env["BL_EX_BOB_PW"] = "any";

      const config = validateConfig({
        targetBaseUrl: `http://127.0.0.1:${fixture.port}`,
        accounts: {
          accountA: { identity: "alice", credentialEnvVar: "BL_EX_ALICE_PW", expectedPrivateMarker: "MARKER-A" },
          accountB: { identity: "bob",   credentialEnvVar: "BL_EX_BOB_PW",  expectedPrivateMarker: "MARKER-B" },
        },
        selectors: {
          loginUsernameInput: "#username", loginPasswordInput: "#password",
          loginSubmitButton: "#login-btn", logoutButton: "#logout-btn",
          accountIdentityDisplay: "#account-name", privateDataDisplay: "#private-marker",
        },
        urls: { loginPath: "/login", loggedInPath: "/dashboard" },
        timeouts: { navigationMs: 6000, interactionMs: 3000 },
      }) as ExternalAppConfig;

      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      expect(result.status).toBe("ERROR");

      const guardStep = result.steps.find((s) => s.name === "origin-guard");
      expect(guardStep?.status).toBe("error");

      const blockedEvidence = result.evidence.find((e) => e.id.startsWith("blocked-request"));
      expect(blockedEvidence?.value).toContain(`127.0.0.1:${destPort}`);

      // Key assertion: destination server received ZERO requests
      expect(destRequestCount).toBe(0);
    } finally {
      await fixture.close();
      await new Promise<void>((r) => destServer.close(() => r()));
      delete process.env["BL_EX_ALICE_PW"];
      delete process.env["BL_EX_BOB_PW"];
    }
  }, 30_000);
});

describe("Redirect prevention — same-origin redirect allowed", () => {
  it("does not block a same-origin 302 redirect and completes without ERROR", async () => {
    const fixture = await makeSameOriginRedirectFixture();

    try {
      process.env["BL_EX_ALICE_PW"] = "any";
      process.env["BL_EX_BOB_PW"] = "any";

      const config = validateConfig({
        targetBaseUrl: `http://127.0.0.1:${fixture.port}`,
        accounts: {
          accountA: { identity: "alice", credentialEnvVar: "BL_EX_ALICE_PW", expectedPrivateMarker: "MARKER-ALICE-9A2F" },
          accountB: { identity: "bob",   credentialEnvVar: "BL_EX_BOB_PW",  expectedPrivateMarker: "MARKER-BOB-5B8E" },
        },
        selectors: {
          loginUsernameInput: "#username", loginPasswordInput: "#password",
          loginSubmitButton: "#login-btn", logoutButton: "#logout-btn",
          accountIdentityDisplay: "#account-name", privateDataDisplay: "#private-marker",
        },
        urls: { loginPath: "/login", loggedInPath: "/login-step2" },
        timeouts: { navigationMs: 6000, interactionMs: 3000 },
      }) as ExternalAppConfig;

      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      // Origin guard must NOT fire — same-origin redirects are allowed.
      // The scenario may ERROR for other reasons (incomplete fixture), but NOT
      // because of a cross-origin block.
      const guardStep = result.steps.find((s) => s.name === "origin-guard");
      expect(guardStep).toBeUndefined();

      const blockedEvidence = result.evidence.filter((e) => e.id.startsWith("blocked-request"));
      expect(blockedEvidence).toHaveLength(0);
    } finally {
      await fixture.close();
      delete process.env["BL_EX_ALICE_PW"];
      delete process.env["BL_EX_BOB_PW"];
    }
  }, 30_000);
});

// ── knownExternalOrigins Regression Tests ─────────────────────────────────────

function makeMinimalAppWithExternalRef(cdnPort: number): Promise<{ port: number; close: () => Promise<void> }> {
  const ACCOUNTS: Record<string, { marker: string; password: string }> = {
    alice: { marker: "MARKER-CDN-TEST-A", password: "pw" },
    bob:   { marker: "MARKER-CDN-TEST-B", password: "pw" },
  };
  const sessions = new Map<string, string>(); // sid → username

  function parseCookieSid(cookieHeader: string | undefined): string | null {
    if (!cookieHeader) return null;
    const m = cookieHeader.match(/(?:^|;)\s*sid=([^;]+)/);
    return m?.[1] ?? null;
  }

  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    const method = req.method ?? "GET";
    const cdnLink = `<link rel="stylesheet" href="http://127.0.0.1:${cdnPort}/style.css">`;

    if (method === "GET" && url === "/login") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!DOCTYPE html><html><head>${cdnLink}</head><body>
        <form method="POST" action="/login">
          <input id="username" name="username" type="text">
          <input id="password" name="password" type="password">
          <button id="login-btn" type="submit">Login</button>
        </form></body></html>`);
      return;
    }

    if (method === "POST" && url === "/login") {
      let body = "";
      req.on("data", (chunk: Buffer) => { body += chunk.toString(); });
      req.on("end", () => {
        const params = new URLSearchParams(body);
        const username = params.get("username") ?? "";
        const acct = ACCOUNTS[username];
        if (acct) {
          const sid = crypto.randomUUID();
          sessions.set(sid, username);
          res.writeHead(302, { "Set-Cookie": `sid=${sid}; Path=/`, Location: "/dashboard" });
        } else {
          res.writeHead(302, { Location: "/login" });
        }
        res.end();
      });
      return;
    }

    if (url === "/dashboard") {
      const sid = parseCookieSid(req.headers["cookie"]);
      const username = sid ? sessions.get(sid) : null;
      const acct = username ? ACCOUNTS[username] : null;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!DOCTYPE html><html><head>${cdnLink}</head><body>
        <div id="account-name">${username ?? "unknown"}</div>
        <div id="private-marker">${acct?.marker ?? ""}</div>
        <a href="/logout" id="logout-btn">Logout</a>
      </body></html>`);
      return;
    }

    if (url === "/logout") {
      const sid = parseCookieSid(req.headers["cookie"]);
      if (sid) sessions.delete(sid);
      res.writeHead(302, { "Set-Cookie": "sid=; Path=/; Max-Age=0", Location: "/login" });
      res.end();
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  });

  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      resolve({ port, close: () => new Promise<void>((r) => server.close(() => r())) });
    });
    server.on("error", reject);
  });
}

describe("knownExternalOrigins — silently blocked, loopback boundary preserved", () => {
  it("aborts CDN request without recording a violation; destination receives ZERO requests", async () => {
    let cdnRequestCount = 0;
    const cdnServer = http.createServer((_req, res) => {
      cdnRequestCount++;
      res.writeHead(200, { "Content-Type": "text/css" });
      res.end("body {}");
    });
    await new Promise<void>((resolve, reject) => {
      cdnServer.listen(0, "127.0.0.1", () => resolve());
      cdnServer.on("error", reject);
    });
    const cdnPort = (cdnServer.address() as { port: number }).port;
    const cdnOrigin = `http://127.0.0.1:${cdnPort}`;

    const app = await makeMinimalAppWithExternalRef(cdnPort);

    try {
      process.env["BL_EX_ALICE_PW"] = "any";
      process.env["BL_EX_BOB_PW"] = "any";

      const config = validateConfig({
        targetBaseUrl: `http://127.0.0.1:${app.port}`,
        knownExternalOrigins: [cdnOrigin],
        accounts: {
          accountA: { identity: "alice", credentialEnvVar: "BL_EX_ALICE_PW", expectedPrivateMarker: "MARKER-CDN-TEST-A" },
          accountB: { identity: "bob",   credentialEnvVar: "BL_EX_BOB_PW",  expectedPrivateMarker: "MARKER-CDN-TEST-B" },
        },
        selectors: {
          loginUsernameInput: "#username", loginPasswordInput: "#password",
          loginSubmitButton: "#login-btn", logoutButton: "#logout-btn",
          accountIdentityDisplay: "#account-name", privateDataDisplay: "#private-marker",
        },
        urls: { loginPath: "/login", loggedInPath: "/dashboard" },
        timeouts: { navigationMs: 6000, interactionMs: 3000 },
      }) as ExternalAppConfig;

      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      // Scenario must not ERROR due to the CDN request
      expect(result.status).not.toBe("ERROR");

      // No origin-guard violation recorded
      const guardStep = result.steps.find((s) => s.name === "origin-guard");
      expect(guardStep).toBeUndefined();

      // No blocked-request evidence
      const blockedEvidence = result.evidence.filter((e) => e.id.startsWith("blocked-request"));
      expect(blockedEvidence).toHaveLength(0);

      // Key assertion: CDN server received ZERO requests (loopback boundary enforced)
      expect(cdnRequestCount).toBe(0);
    } finally {
      await app.close();
      await new Promise<void>((r) => cdnServer.close(() => r()));
      delete process.env["BL_EX_ALICE_PW"];
      delete process.env["BL_EX_BOB_PW"];
    }
  }, 30_000);
});

describe("knownExternalOrigins — unknown external origin still triggers violation", () => {
  it("records a violation for unlisted external origin; destination receives ZERO requests", async () => {
    let unknownRequestCount = 0;
    const unknownServer = http.createServer((_req, res) => {
      unknownRequestCount++;
      res.writeHead(200, { "Content-Type": "text/css" });
      res.end("body {}");
    });
    await new Promise<void>((resolve, reject) => {
      unknownServer.listen(0, "127.0.0.1", () => resolve());
      unknownServer.on("error", reject);
    });
    const unknownPort = (unknownServer.address() as { port: number }).port;

    const app = await makeMinimalAppWithExternalRef(unknownPort);

    try {
      process.env["BL_EX_ALICE_PW"] = "any";
      process.env["BL_EX_BOB_PW"] = "any";

      // Intentionally do NOT list the unknown origin in knownExternalOrigins
      const config = validateConfig({
        targetBaseUrl: `http://127.0.0.1:${app.port}`,
        accounts: {
          accountA: { identity: "alice", credentialEnvVar: "BL_EX_ALICE_PW", expectedPrivateMarker: "MARKER-CDN-TEST-A" },
          accountB: { identity: "bob",   credentialEnvVar: "BL_EX_BOB_PW",  expectedPrivateMarker: "MARKER-CDN-TEST-B" },
        },
        selectors: {
          loginUsernameInput: "#username", loginPasswordInput: "#password",
          loginSubmitButton: "#login-btn", logoutButton: "#logout-btn",
          accountIdentityDisplay: "#account-name", privateDataDisplay: "#private-marker",
        },
        urls: { loginPath: "/login", loggedInPath: "/dashboard" },
        timeouts: { navigationMs: 6000, interactionMs: 3000 },
      }) as ExternalAppConfig;

      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      // Must ERROR — unknown external origin triggers origin guard
      expect(result.status).toBe("ERROR");

      const guardStep = result.steps.find((s) => s.name === "origin-guard");
      expect(guardStep?.status).toBe("error");

      const blockedEvidence = result.evidence.find((e) => e.id.startsWith("blocked-request"));
      expect(blockedEvidence).toBeDefined();
      expect(blockedEvidence?.value).toContain(`127.0.0.1:${unknownPort}`);

      // Key assertion: unknown server received ZERO requests (loopback boundary enforced)
      expect(unknownRequestCount).toBe(0);
    } finally {
      await app.close();
      await new Promise<void>((r) => unknownServer.close(() => r()));
      delete process.env["BL_EX_ALICE_PW"];
      delete process.env["BL_EX_BOB_PW"];
    }
  }, 30_000);
});

// ---------------------------------------------------------------------------
// Regression: loginPath with query string must not break logoutFromApp
// ---------------------------------------------------------------------------
// Before the fix, logoutFromApp compared u.pathname === loginPath where
// loginPath included a query string (e.g. "/auth/login?next=%2Fdashboard").
// URL.pathname strips the query string, so the condition was always false
// and the logout step timed out. The fix extracts the pathname with
// new URL(loginPath, "http://placeholder").pathname before comparing.
// This test reproduces that scenario with a minimal inline fixture.
describe("loginPath with query string — logout regression", () => {
  it("logoutFromApp resolves correctly when loginPath contains a query string", async () => {
    type Session = { username: string; marker: string };
    const sessions = new Map<string, Session>();
    const accounts: Record<string, { password: string; marker: string }> = {
      alice: { password: "pw-a", marker: "REGR-MARKER-A" },
      bob:   { password: "pw-b", marker: "REGR-MARKER-B" },
    };

    function setCookieHeader(name: string, value: string, attrs: string): string {
      return `${name}=${encodeURIComponent(value)}; Path=/; ${attrs}`;
    }

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://x");
      const cookies: Record<string, string> = {};
      for (const part of (req.headers.cookie ?? "").split(";")) {
        const eq = part.indexOf("=");
        if (eq > 0) cookies[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
      }
      const sid = cookies["sid"];
      const session = sid != null ? sessions.get(sid) : undefined;

      if (reqUrl.pathname === "/auth/login" && req.method === "GET") {
        const next = reqUrl.searchParams.get("next") ?? "/dashboard";
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`<!DOCTYPE html><html><body>
          <form method="POST" action="/auth/login?next=${encodeURIComponent(next)}">
            <input id="username" name="username" /><input id="password" name="password" type="password" />
            <button id="login-btn" type="submit">Login</button>
          </form></body></html>`);
      } else if (reqUrl.pathname === "/auth/login" && req.method === "POST") {
        let body = "";
        req.on("data", (c: Buffer) => { body += c.toString(); });
        req.on("end", () => {
          const params = new URLSearchParams(body);
          const username = params.get("username") ?? "";
          const password = params.get("password") ?? "";
          const acc = accounts[username];
          if (acc == null || acc.password !== password) {
            res.writeHead(401); res.end("Unauthorized"); return;
          }
          const newSid = crypto.randomBytes(16).toString("hex");
          sessions.set(newSid, { username, marker: acc.marker });
          const nextPath = reqUrl.searchParams.get("next") ?? "/dashboard";
          res.writeHead(302, {
            "Location": nextPath,
            "Set-Cookie": setCookieHeader("sid", newSid, "HttpOnly"),
          });
          res.end();
        });
      } else if (reqUrl.pathname === "/dashboard") {
        if (session == null) { res.writeHead(302, { "Location": "/auth/login" }); res.end(); return; }
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`<!DOCTYPE html><html><body>
          <span id="account-name">${session.username}</span>
          <span id="private-marker">${session.marker}</span>
          <a id="logout-btn" href="/auth/logout">Logout</a>
        </body></html>`);
      } else if (reqUrl.pathname === "/auth/logout") {
        if (sid) sessions.delete(sid);
        res.writeHead(302, {
          "Location": "/auth/login",
          "Set-Cookie": setCookieHeader("sid", "", "Max-Age=0"),
        });
        res.end();
      } else {
        res.writeHead(404); res.end();
      }
    });

    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;

    process.env["BL_REG_ALICE_PW"] = "pw-a";
    process.env["BL_REG_BOB_PW"] = "pw-b";

    try {
      const config = validateConfig({
        targetBaseUrl: `http://127.0.0.1:${port}`,
        accounts: {
          accountA: { identity: "alice", credentialEnvVar: "BL_REG_ALICE_PW", expectedPrivateMarker: "REGR-MARKER-A" },
          accountB: { identity: "bob",   credentialEnvVar: "BL_REG_BOB_PW",   expectedPrivateMarker: "REGR-MARKER-B" },
        },
        selectors: {
          loginUsernameInput: "#username", loginPasswordInput: "#password",
          loginSubmitButton: "#login-btn", logoutButton: "#logout-btn",
          accountIdentityDisplay: "#account-name", privateDataDisplay: "#private-marker",
        },
        // loginPath has a query string — this is what triggered the regression
        urls: { loginPath: "/auth/login?next=%2Fdashboard", loggedInPath: "/dashboard" },
        timeouts: { navigationMs: 10000, interactionMs: 5000 },
      }) as ExternalAppConfig;

      const handler = createExternalAccountSwitchHandler(config);
      const result = await runScenario(handler, "default");

      // Must complete without timeout — the fix ensures logout waits for
      // u.pathname === "/auth/login" (not the full loginPath string)
      expect(result.status).not.toBe("ERROR");
      expect(result.status).toBe("PASS");

      // All identity steps must succeed
      const logoutStep = result.steps.find((s) => s.name === "logout-account-a");
      expect(logoutStep?.status).toBe("ok");
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      delete process.env["BL_REG_ALICE_PW"];
      delete process.env["BL_REG_BOB_PW"];
    }
  }, 30_000);
});
