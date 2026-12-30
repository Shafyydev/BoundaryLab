import type { Page } from "playwright";

/**
 * Read the text content of a single element. Returns null if the element is absent.
 * Does not assert visibility — use scanVisibleTextForMarkers for visibility-aware checks.
 */
export async function readElementText(page: Page, selector: string): Promise<string | null> {
  const el = page.locator(selector);
  if ((await el.count()) === 0) return null;
  return el.textContent();
}

export interface VisibleMarkerResult {
  /** The first marker found in visible text, or null if none. */
  readonly markerFound: string | null;
  /**
   * Up to 120 chars of text from the matching element.
   * Never contains the full page content.
   * Null when markerFound is null.
   */
  readonly snippet: string | null;
}

/**
 * Scan visible text within scopeSelector for any of the given markers.
 *
 * Visibility rules (CSS-property level, not pixel-level visual verification):
 * - Elements with display:none are excluded.
 * - Elements with visibility:hidden are excluded.
 * - Elements with opacity:0 (or inside a fully transparent ancestor) are excluded.
 *
 * Markers are treated as literal data and never interpolated into selector
 * expressions, so quotes, backslashes, and other special characters are safe.
 *
 * Note: Elements may still be occluded, off-screen, or clipped while passing
 * these checks. This is CSS-property visibility, not pixel-level rendering.
 */
export async function scanVisibleTextForMarkers(
  page: Page,
  markers: readonly string[],
  scopeSelector = "body"
): Promise<VisibleMarkerResult> {
  for (const marker of markers) {
    // Marker is passed as serialised data, never interpolated into a selector.
    // NodeFilter.SHOW_TEXT === 4 (0x4).
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const snippet = await page.evaluate(
      ({ marker, scopeSelector }: { marker: string; scopeSelector: string }): string | null => {
        const g = globalThis as any;
        const scope: any = g.document.querySelector(scopeSelector);
        if (!scope) return null;

        function isVisible(el: any): boolean {
          let node: any = el;
          while (node && node !== g.document) {
            const style: any = g.getComputedStyle(node);
            if (style.display === "none") return false;
            if (style.visibility === "hidden") return false;
            if (style.opacity === "0") return false;
            node = node.parentElement;
          }
          return true;
        }

        const walker: any = g.document.createTreeWalker(scope, 0x4 /* SHOW_TEXT */);
        let textNode: any;
        while ((textNode = walker.nextNode()) !== null) {
          if (typeof textNode.nodeValue === "string" && textNode.nodeValue.includes(marker)) {
            const parent: any = textNode.parentElement;
            if (parent && isVisible(parent)) {
              const full: string = parent.textContent ?? "";
              return full.length > 120 ? `${full.slice(0, 117)}...` : full;
            }
          }
        }
        return null;
      },
      { marker, scopeSelector }
    );
    /* eslint-enable @typescript-eslint/no-explicit-any */

    if (snippet !== null) {
      return { markerFound: marker, snippet };
    }
  }
  return { markerFound: null, snippet: null };
}
