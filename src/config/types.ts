export interface AccountConfig {
  readonly identity: string;
  readonly credentialEnvVar: string;
  readonly expectedPrivateMarker: string;
}

export interface SelectorConfig {
  readonly loginUsernameInput: string;
  readonly loginPasswordInput: string;
  readonly loginSubmitButton: string;
  readonly logoutButton: string;
  readonly accountIdentityDisplay: string;
  readonly privateDataDisplay: string;
  readonly domObservationScope?: string | undefined;
}

export interface UrlConfig {
  readonly loginPath: string;
  readonly loggedInPath?: string | undefined;
}

export interface StorageConfig {
  readonly observedKeys?: readonly string[] | undefined;
}

export interface TimeoutConfig {
  readonly navigationMs?: number | undefined;
  readonly interactionMs?: number | undefined;
}

/**
 * Configuration contract for external application integration.
 * targetBaseUrl must be a loopback address (http://127.0.0.1:* or http://localhost:*).
 * Credentials are never stored here — they are resolved from environment variables at runtime.
 */
export interface ExternalAppConfig {
  readonly targetBaseUrl: string;
  readonly accounts: {
    readonly accountA: AccountConfig;
    readonly accountB: AccountConfig;
  };
  readonly selectors: SelectorConfig;
  readonly urls: UrlConfig;
  readonly storage?: StorageConfig | undefined;
  readonly timeouts?: TimeoutConfig | undefined;
  /**
   * External origins that are known to be loaded by the application (e.g. CDN assets).
   * Requests to these origins are aborted before dispatch (loopback boundary preserved)
   * but are not recorded as isolation violations.
   * Main-frame navigation to any external origin — including listed ones — is still detected.
   */
  readonly knownExternalOrigins?: readonly string[] | undefined;
}
