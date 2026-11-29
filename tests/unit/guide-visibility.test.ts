import { describe, expect, it } from "vitest";

import {
  canShowFloatingGuide,
  getGuideIntroRemainingMs,
  GUIDE_INTRO_DURATION_MS,
} from "@/lib/onboarding/guide-visibility";

describe("temporary onboarding guide", () => {
  const created = Date.UTC(2026, 10, 25);
  it("uses a strict three-day account-age window", () => {
    expect(getGuideIntroRemainingMs(created, created)).toBe(GUIDE_INTRO_DURATION_MS);
    expect(getGuideIntroRemainingMs(created, created + GUIDE_INTRO_DURATION_MS - 1)).toBe(1);
    expect(getGuideIntroRemainingMs(created, created + GUIDE_INTRO_DURATION_MS)).toBe(0);
    expect(getGuideIntroRemainingMs(created, created + GUIDE_INTRO_DURATION_MS + 1)).toBe(0);
  });

  it("does not show floating onboarding for missing or invalid timestamps", () => {
    expect(getGuideIntroRemainingMs(null, created)).toBe(0);
    expect(getGuideIntroRemainingMs(Number.NaN, created)).toBe(0);
    expect(getGuideIntroRemainingMs(created + 1, created)).toBe(0);
  });

  it("never competes with message list or conversation controls", () => {
    expect(canShowFloatingGuide("/app", true)).toBe(true);
    expect(canShowFloatingGuide("/app/settings", true)).toBe(true);
    expect(canShowFloatingGuide("/app/messages", true)).toBe(false);
    expect(canShowFloatingGuide("/app/messages/abc", true)).toBe(false);
    expect(canShowFloatingGuide("/app", false)).toBe(false);
  });
});
