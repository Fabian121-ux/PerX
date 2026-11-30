export type ActivityBanner = {
  id: string;
  kind: "message" | "post" | "activity";
  title: string;
  body: string;
  href: string;
  notificationId?: string;
};

export type ActivityBannerSnapshot = {
  notifications: ActivityBanner[] | null;
  posts: ActivityBanner[] | null;
};

export const ACTIVITY_POLL_MS = 30_000;
export const ACTIVITY_WINDOW_MS = 5 * 60_000;
export const ACTIVITY_LIMIT = 12;

export function isCurrentActivityDestination(pathname: string, href: string) {
  const destination = href.split("?")[0];
  return pathname === destination &&
    (destination.startsWith("/app/messages/") || destination.startsWith("/posts/") || destination === "/app/notifications");
}

// A first successful snapshot establishes a baseline, not a burst of old alerts.
// Unavailable sources never reset the baseline.
export function collectNewActivity(
  current: ActivityBanner[] | null,
  seen: Set<string> | null,
  pathname: string,
): { seen: Set<string> | null; fresh: ActivityBanner[] } {
  if (current === null) return { seen, fresh: [] };
  const ids = new Set(current.map((item) => item.id));
  const fresh = seen === null ? [] : current.filter((item) => !seen.has(item.id) && !isCurrentActivityDestination(pathname, item.href));
  if (seen) for (const id of seen) ids.add(id);
  // Bound memory; newest snapshot IDs are inserted first and retained.
  return { seen: new Set([...ids].slice(0, 300)), fresh };
}
