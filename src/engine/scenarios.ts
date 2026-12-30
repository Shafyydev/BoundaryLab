import { ScenarioRegistry } from "./registry.js";
import type { ScenarioHandler } from "./types.js";
import { startFixture, EXPECTED_MARKERS } from "../fixtures/server.js";
import {
  startDelayedResponseFixture,
  DR_EXPECTED_MARKERS,
} from "../fixtures/delayed-response-server.js";
import { startPermissionFixture } from "../fixtures/permission-downgrade-server.js";
import { openBrowser } from "../adapters/browser.js";
import { runAccountSwitchScenario } from "../scenarios/account-switch.js";
import { runDelayedResponseScenario } from "../scenarios/delayed-response.js";
import { runPermissionDowngradeScenario } from "../scenarios/permission-downgrade.js";

const accountSwitchHandler: ScenarioHandler = {
  id: "account-switch-isolation-v1",
  name: "Account Switch Isolation",
  description:
    "Detects data isolation failures (DOM and localStorage leaks) when switching between accounts.",
  supportedVariants: ["clean", "leaky", "storage-only", "missing-marker"],
  async execute(variant, cleanup) {
    const fixture = await startFixture(variant as "clean" | "leaky" | "storage-only" | "missing-marker");
    cleanup.register(() => fixture.close());

    const browserHandle = await openBrowser({ headless: true });
    cleanup.register(() => browserHandle.browser.close());

    const session = await browserHandle.newSession();
    cleanup.register(() => session.close());

    return runAccountSwitchScenario({
      page: session.page,
      baseUrl: `http://127.0.0.1:${fixture.port}`,
      accountA: "account-a",
      accountB: "account-b",
      expectedMarkerA: EXPECTED_MARKERS["account-a"] as string,
      expectedMarkerB: EXPECTED_MARKERS["account-b"] as string,
    });
  },
};

const delayedResponseHandler: ScenarioHandler = {
  id: "delayed-response-isolation-v1",
  name: "Delayed Response Isolation",
  description:
    "Detects cross-account data exposure when a stale network response arrives after an account switch.",
  supportedVariants: ["clean", "leaky"],
  async execute(variant, cleanup) {
    const fixture = await startDelayedResponseFixture(variant as "clean" | "leaky");
    cleanup.register(() => fixture.close());

    const browserHandle = await openBrowser({ headless: true });
    cleanup.register(() => browserHandle.browser.close());

    const session = await browserHandle.newSession();
    cleanup.register(() => session.close());

    return runDelayedResponseScenario({
      page: session.page,
      baseUrl: `http://127.0.0.1:${fixture.port}`,
      accountA: "account-a",
      accountB: "account-b",
      expectedMarkerA: DR_EXPECTED_MARKERS["account-a"] as string,
      expectedMarkerB: DR_EXPECTED_MARKERS["account-b"] as string,
    });
  },
};

const permissionDowngradeHandler: ScenarioHandler = {
  id: "permission-downgrade-v1",
  name: "Permission Downgrade",
  description:
    "Detects authorization failures where a session retains privileges after a server-side permission downgrade.",
  supportedVariants: ["clean", "leaky", "silent"],
  async execute(variant, cleanup) {
    const fixture = await startPermissionFixture(variant as "clean" | "leaky" | "silent");
    cleanup.register(() => fixture.close());

    const browserHandle = await openBrowser({ headless: true });
    cleanup.register(() => browserHandle.browser.close());

    const session = await browserHandle.newSession();
    cleanup.register(() => session.close());

    return runPermissionDowngradeScenario({
      page: session.page,
      baseUrl: `http://127.0.0.1:${fixture.port}`,
      userId: "demo-user",
    });
  },
};

export const defaultRegistry = new ScenarioRegistry();
defaultRegistry.register(accountSwitchHandler);
defaultRegistry.register(delayedResponseHandler);
defaultRegistry.register(permissionDowngradeHandler);
