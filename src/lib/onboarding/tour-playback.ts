import { clampSpotlight, type SpotlightRect } from "./product-tour";

export type TourPlaybackMode = "playing" | "paused" | "manual";

export function findTourElement(selector: string, root: ParentNode = document): HTMLElement | undefined {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).find((node) => {
    const rect = node.getBoundingClientRect();
    return node.isConnected && rect.width > 2 && rect.height > 2 &&
      node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden" &&
      !node.closest("[data-tour-player]");
  });
}

// Only navigate to known internal tour destinations through real anchors.
// Never click an arbitrary selector, form submitter, or external link.
export function findTourLink(route: string, root: ParentNode = document) {
  if (!/^\/app(?:\/[a-zA-Z0-9_-]+)*$/.test(route)) return undefined;
  return Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]")).find((link) => {
    if (link.getAttribute("href") !== route || link.target === "_blank" || link.hasAttribute("download")) return false;
    const rect = link.getBoundingClientRect();
    return rect.width > 2 && rect.height > 2 && link.getClientRects().length > 0 &&
      getComputedStyle(link).visibility !== "hidden" && !link.closest("[data-tour-player]");
  });
}

export function getTourRect(target: HTMLElement): SpotlightRect | null {
  return clampSpotlight(target.getBoundingClientRect(), window.innerWidth, window.innerHeight);
}

export function tourMenuSelectors(route: string) {
  if (route === "/app/settings" || route === "/app/service-center") {
    return ['button[aria-label="Open secondary menu"]', 'button[aria-label="Open account menu"]', 'button[aria-label="Open PtahX feature directory"]', 'button[aria-label="Show app navigation"]'];
  }
  return ['button[aria-label="Open PtahX feature directory"]', 'button[aria-label="Show app navigation"]', 'button[aria-label="Open secondary menu"]'];
}

export const TOUR_MODE_EVENT = "ptahx-tour-mode-change";

// No timer is scheduled when playback is paused or waiting for manual input.
// Abort removes listeners immediately when a step changes or the player exits.
export function waitForTourChange(signal: AbortSignal, timeoutMs?: number): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      window.removeEventListener(TOUR_MODE_EVENT, finish);
      document.removeEventListener("visibilitychange", finish);
      resolve();
    };
    signal.addEventListener("abort", finish, { once: true });
    window.addEventListener(TOUR_MODE_EVENT, finish, { once: true });
    document.addEventListener("visibilitychange", finish, { once: true });
    if (timeoutMs !== undefined) timer = setTimeout(finish, timeoutMs);
  });
}

export function tourRectsStable(a: Pick<DOMRect, "left" | "top" | "width" | "height">, b: Pick<DOMRect, "left" | "top" | "width" | "height">) {
  return Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;
}
