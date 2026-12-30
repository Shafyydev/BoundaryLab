import type { Violation } from "../core/types.js";

/**
 * A DOM observation channel carrying the result of a visible-text scan.
 * markerFound is the marker string if detected in visible DOM, null otherwise.
 */
export interface DomChannel {
  readonly kind: "dom";
  readonly evidenceId: string;
  /** The marker string if found in visible DOM; null if not found. */
  readonly markerFound: string | null;
}

/** A storage observation channel carrying the raw value of a declared key. */
export interface StorageChannel {
  readonly kind: "storage";
  readonly evidenceId: string;
  readonly key: string;
  /** The stored value, or null if the key is absent. */
  readonly observedValue: string | null;
}

export type ObservationChannel = DomChannel | StorageChannel;

export interface IsolationInput {
  /** The marker that must not appear in Account B's session. */
  readonly forbiddenMarker: string;
  /** One or more observation channels to check. */
  readonly channels: readonly ObservationChannel[];
}

export interface IsolationResult {
  readonly violations: readonly Violation[];
}

/**
 * Verify that the forbidden marker is absent from all observation channels.
 *
 * DOM channel: violation if markerFound === forbiddenMarker.
 * Storage channel: violation if observedValue === forbiddenMarker (exact match).
 *
 * This verifier is pure — no Playwright, no I/O, no fixture dependencies.
 */
export function verifyDataIsolation(input: IsolationInput): IsolationResult {
  const violations: Violation[] = [];

  for (const channel of input.channels) {
    if (channel.kind === "dom") {
      if (channel.markerFound === input.forbiddenMarker) {
        violations.push({
          kind: "data_isolation",
          message: `Forbidden marker "${input.forbiddenMarker}" found in visible DOM`,
          severity: "critical",
          evidenceId: channel.evidenceId,
        });
      }
    } else {
      // storage channel — exact match
      if (channel.observedValue === input.forbiddenMarker) {
        violations.push({
          kind: "data_isolation",
          message: `Forbidden marker "${input.forbiddenMarker}" found in localStorage["${channel.key}"]`,
          severity: "critical",
          evidenceId: channel.evidenceId,
        });
      }
    }
  }

  return { violations };
}
