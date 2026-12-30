import type { ExternalAppConfig, AccountConfig, SelectorConfig, UrlConfig } from "./types.js";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost"]);

const SELECTOR_REQUIRED_FIELDS = [
  "loginUsernameInput",
  "loginPasswordInput",
  "loginSubmitButton",
  "logoutButton",
  "accountIdentityDisplay",
  "privateDataDisplay",
] as const;

function enforceLoopback(raw: string): void {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid targetBaseUrl: "${raw}"`);
  }
  if (parsed.protocol !== "http:") {
    throw new Error(
      `targetBaseUrl must use http:// protocol, got: "${parsed.protocol}"`
    );
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `targetBaseUrl must be a loopback address (127.0.0.1 or localhost), got hostname: "${parsed.hostname}"`
    );
  }
}

function requireString(obj: Record<string, unknown>, field: string, ctx: string): void {
  if (typeof obj[field] !== "string" || (obj[field] as string).trim() === "") {
    throw new Error(`Invalid config: ${ctx}.${field} must be a non-empty string`);
  }
}

function validateAccountConfig(a: unknown, ctx: string): AccountConfig {
  if (typeof a !== "object" || a === null) {
    throw new Error(`Invalid config: ${ctx} must be an object`);
  }
  const r = a as Record<string, unknown>;
  requireString(r, "identity", ctx);
  requireString(r, "credentialEnvVar", ctx);
  requireString(r, "expectedPrivateMarker", ctx);
  return a as AccountConfig;
}

function validateSelectors(s: unknown): SelectorConfig {
  if (typeof s !== "object" || s === null) {
    throw new Error("Invalid config: selectors must be an object");
  }
  const r = s as Record<string, unknown>;
  for (const field of SELECTOR_REQUIRED_FIELDS) {
    requireString(r, field, "selectors");
  }
  return s as SelectorConfig;
}

function validateUrls(u: unknown): UrlConfig {
  if (typeof u !== "object" || u === null) {
    throw new Error("Invalid config: urls must be an object");
  }
  const r = u as Record<string, unknown>;
  requireString(r, "loginPath", "urls");
  return u as UrlConfig;
}

export function validateConfig(data: unknown): ExternalAppConfig {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("Invalid config: expected a JSON object");
  }
  const r = data as Record<string, unknown>;

  if (typeof r["targetBaseUrl"] !== "string" || r["targetBaseUrl"].trim() === "") {
    throw new Error("Invalid config: targetBaseUrl must be a non-empty string");
  }
  enforceLoopback(r["targetBaseUrl"] as string);

  if (typeof r["accounts"] !== "object" || r["accounts"] === null) {
    throw new Error("Invalid config: accounts must be an object");
  }
  const accounts = r["accounts"] as Record<string, unknown>;
  validateAccountConfig(accounts["accountA"], "accounts.accountA");
  validateAccountConfig(accounts["accountB"], "accounts.accountB");

  validateSelectors(r["selectors"]);
  validateUrls(r["urls"]);

  if (r["knownExternalOrigins"] !== undefined) {
    if (!Array.isArray(r["knownExternalOrigins"])) {
      throw new Error("Invalid config: knownExternalOrigins must be an array");
    }
    for (let i = 0; i < (r["knownExternalOrigins"] as unknown[]).length; i++) {
      if (typeof (r["knownExternalOrigins"] as unknown[])[i] !== "string") {
        throw new Error(`Invalid config: knownExternalOrigins[${i}] must be a string`);
      }
    }
  }

  return data as ExternalAppConfig;
}

export function resolveCredentials(
  config: ExternalAppConfig
): { credA: string; credB: string } {
  const credA = process.env[config.accounts.accountA.credentialEnvVar];
  const credB = process.env[config.accounts.accountB.credentialEnvVar];

  if (!credA) {
    throw new Error(
      `Missing credential: environment variable "${config.accounts.accountA.credentialEnvVar}" is not set`
    );
  }
  if (!credB) {
    throw new Error(
      `Missing credential: environment variable "${config.accounts.accountB.credentialEnvVar}" is not set`
    );
  }
  return { credA, credB };
}
