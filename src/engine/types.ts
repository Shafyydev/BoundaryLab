import type { ScenarioResult } from "../core/types.js";

/**
 * Push-based cleanup registration. Each resource registers its teardown
 * immediately after acquisition. The runner drains in reverse order.
 */
export interface CleanupStack {
  register(fn: () => Promise<void>): void;
}

/**
 * A registered scenario definition. Encapsulates setup, execution, and resource
 * description without coupling the engine to fixture or browser specifics.
 */
export interface ScenarioHandler {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Variants accepted by execute(); used for listing and validation. */
  readonly supportedVariants: readonly string[];
  /**
   * Acquire resources (registering cleanup immediately), run the scenario, and
   * return a ScenarioResult. Must not throw — return ERROR status on failure.
   */
  execute(variant: string, cleanup: CleanupStack): Promise<ScenarioResult>;
}
