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
