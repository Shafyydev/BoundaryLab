import type { Page } from "playwright";

export interface StorageObservation {
  readonly key: string;
  /** The stored value, or null if the key is absent. */
  readonly value: string | null;
}

/**
 * Read one or more declared localStorage keys from the page's current context.
 * Requires the page to have an active document (after navigation).
 */
export async function readLocalStorageKeys(
  page: Page,
  keys: readonly string[]
): Promise<StorageObservation[]> {
  const result: StorageObservation[] = [];
  for (const key of keys) {
    const value = await page.evaluate(
      (k: string) => localStorage.getItem(k),
      key
    );
    result.push({ key, value });
  }
  return result;
}
