/**
 * Authoritative resource-state observation through an injected reader contract.
 *
 * The reader is injected by the scenario so observers remain independent of
 * transport details (HTTP, browser fetch, direct DB query, etc.).
 */

/** Returns the current authoritative value of a resource. Throws on failure. */
export type ResourceReader = () => Promise<string>;

export interface ResourceObservation {
  readonly value: string;
  readonly timestamp: number;
}

/**
 * Read the current authoritative state of a resource via the injected reader.
 * Throws if the reader fails — callers should wrap in try/catch and produce ERROR.
 */
export async function readResourceState(reader: ResourceReader): Promise<ResourceObservation> {
  const value = await reader();
  return { value, timestamp: Date.now() };
}
