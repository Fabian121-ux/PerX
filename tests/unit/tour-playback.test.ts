// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { findTourLink, tourMenuSelectors } from "@/lib/onboarding/tour-playback";

describe("safe tour navigation", () => {
  afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });
  it("selects only an exact visible internal navigation link", () => {
    document.body.innerHTML = '<a href="/app/settings" target="_blank">Other window</a><a href="/app/settings" download>Download</a><a href="/app/settings">Settings</a><a href="https://example.test/app/settings">External</a><button>Submit</button>';
    const rect = { left: 20, top: 20, right: 100, bottom: 60, width: 80, height: 40, x: 20, y: 20, toJSON: () => ({}) };
    for (const node of document.querySelectorAll("a")) {
      vi.spyOn(node, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(node, "getClientRects").mockReturnValue(Object.assign([rect], { item: (i: number) => i === 0 ? rect : null }) as unknown as DOMRectList);
    }
    expect(findTourLink("/app/settings")?.textContent).toBe("Settings");
    expect(findTourLink("https://example.test/app/settings")).toBeUndefined();
    expect(findTourLink("/sign-out")).toBeUndefined();
    expect(findTourLink("/app/settings?change=true")).toBeUndefined();
  });
  it("prefers the real mobile and desktop account menus for settings", () => {
    expect(tourMenuSelectors("/app/settings").slice(0, 2)).toEqual([
      'button[aria-label="Open secondary menu"]', 'button[aria-label="Open account menu"]',
    ]);
  });
});
