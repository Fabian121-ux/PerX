// The floating onboarding shortcut is temporary, based on account age rather
// than a browser's first visit. Missing or invalid account dates fail closed.
export const GUIDE_INTRO_DURATION_MS = 3 * 24 * 60 * 60 * 1000;

export function getGuideIntroRemainingMs(
  createdAtMs: number | null,
  nowMs: number,
): number {
  if (createdAtMs === null || !Number.isFinite(createdAtMs) ||
      !Number.isFinite(nowMs) || createdAtMs > nowMs) return 0;
  return Math.max(0, GUIDE_INTRO_DURATION_MS - (nowMs - createdAtMs));
}

export function canShowFloatingGuide(pathname: string, withinIntro: boolean) {
  // The message list has a floating compose action; conversations have a
  // dedicated composer. Never compete with either.
  return withinIntro && pathname !== "/app/messages" &&
    !pathname.startsWith("/app/messages/");
}
