import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { validateConfig, resolveCredentials } from "./validator.js";
import type { ExternalAppConfig } from "./types.js";

const VALID_CONFIG = {
  targetBaseUrl: "http://127.0.0.1:3000",
  accounts: {
    accountA: {
      identity: "alice",
      credentialEnvVar: "TEST_ALICE_PW",
      expectedPrivateMarker: "MARKER-A",
    },
    accountB: {
      identity: "bob",
      credentialEnvVar: "TEST_BOB_PW",
      expectedPrivateMarker: "MARKER-B",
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
  urls: {
    loginPath: "/login",
    loggedInPath: "/dashboard",
  },
  storage: { observedKeys: ["session.prev"] },
  timeouts: { navigationMs: 5000, interactionMs: 3000 },
};

describe("validateConfig", () => {
  it("accepts a valid config object", () => {
    const result = validateConfig(VALID_CONFIG);
    expect(result.targetBaseUrl).toBe("http://127.0.0.1:3000");
    expect(result.accounts.accountA.identity).toBe("alice");
  });

  it("accepts localhost as loopback address", () => {
    const cfg = { ...VALID_CONFIG, targetBaseUrl: "http://localhost:4000" };
    expect(() => validateConfig(cfg)).not.toThrow();
  });

  it("rejects non-object input", () => {
    expect(() => validateConfig("string")).toThrow("expected a JSON object");
    expect(() => validateConfig(null)).toThrow("expected a JSON object");
    expect(() => validateConfig([1, 2])).toThrow("expected a JSON object");
  });

  it("rejects missing targetBaseUrl", () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { targetBaseUrl: _url, ...rest } = VALID_CONFIG;
    expect(() => validateConfig(rest)).toThrow("targetBaseUrl");
  });

  it("rejects external hostname in targetBaseUrl", () => {
    const cfg = { ...VALID_CONFIG, targetBaseUrl: "http://example.com:3000" };
    expect(() => validateConfig(cfg)).toThrow("loopback");
  });

  it("rejects HTTPS targetBaseUrl", () => {
    const cfg = { ...VALID_CONFIG, targetBaseUrl: "https://127.0.0.1:3000" };
    expect(() => validateConfig(cfg)).toThrow("http://");
  });

  it("rejects malformed targetBaseUrl", () => {
    const cfg = { ...VALID_CONFIG, targetBaseUrl: "not-a-url" };
    expect(() => validateConfig(cfg)).toThrow("Invalid targetBaseUrl");
  });

  it("rejects 0.0.0.0 (wildcard, not loopback)", () => {
    const cfg = { ...VALID_CONFIG, targetBaseUrl: "http://0.0.0.0:3000" };
    expect(() => validateConfig(cfg)).toThrow("loopback");
  });

  it("rejects missing accounts object", () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { accounts: _accounts, ...rest } = VALID_CONFIG;
    expect(() => validateConfig(rest)).toThrow("accounts");
  });

  it("rejects missing credentialEnvVar in account", () => {
    const cfg = {
      ...VALID_CONFIG,
      accounts: {
        ...VALID_CONFIG.accounts,
        accountA: { identity: "alice", expectedPrivateMarker: "MARKER-A" },
      },
    };
    expect(() => validateConfig(cfg)).toThrow("credentialEnvVar");
  });

  it("rejects missing selectors", () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { selectors: _sel, ...rest } = VALID_CONFIG;
    expect(() => validateConfig(rest)).toThrow("selectors");
  });

  it("rejects missing loginPath in urls", () => {
    const cfg = { ...VALID_CONFIG, urls: { loggedInPath: "/dashboard" } };
    expect(() => validateConfig(cfg)).toThrow("loginPath");
  });

  it("rejects empty-string identity", () => {
    const cfg = {
      ...VALID_CONFIG,
      accounts: {
        ...VALID_CONFIG.accounts,
        accountA: { ...VALID_CONFIG.accounts.accountA, identity: "" },
      },
    };
    expect(() => validateConfig(cfg)).toThrow("identity");
  });
});

describe("resolveCredentials", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    savedEnv["TEST_ALICE_PW"] = process.env["TEST_ALICE_PW"];
    savedEnv["TEST_BOB_PW"] = process.env["TEST_BOB_PW"];
  });

  afterEach(() => {
    if (savedEnv["TEST_ALICE_PW"] === undefined) {
      delete process.env["TEST_ALICE_PW"];
    } else {
      process.env["TEST_ALICE_PW"] = savedEnv["TEST_ALICE_PW"];
    }
    if (savedEnv["TEST_BOB_PW"] === undefined) {
      delete process.env["TEST_BOB_PW"];
    } else {
      process.env["TEST_BOB_PW"] = savedEnv["TEST_BOB_PW"];
    }
  });

  it("resolves credentials from environment variables", () => {
    process.env["TEST_ALICE_PW"] = "pw-alice";
    process.env["TEST_BOB_PW"] = "pw-bob";
    const config = validateConfig(VALID_CONFIG) as ExternalAppConfig;
    const { credA, credB } = resolveCredentials(config);
    expect(credA).toBe("pw-alice");
    expect(credB).toBe("pw-bob");
  });

  it("throws when Account A env var is missing", () => {
    delete process.env["TEST_ALICE_PW"];
    process.env["TEST_BOB_PW"] = "pw-bob";
    const config = validateConfig(VALID_CONFIG) as ExternalAppConfig;
    expect(() => resolveCredentials(config)).toThrow("TEST_ALICE_PW");
  });

  it("throws when Account B env var is missing", () => {
    process.env["TEST_ALICE_PW"] = "pw-alice";
    delete process.env["TEST_BOB_PW"];
    const config = validateConfig(VALID_CONFIG) as ExternalAppConfig;
    expect(() => resolveCredentials(config)).toThrow("TEST_BOB_PW");
  });
});
