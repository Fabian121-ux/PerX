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

// Connection posts establish a baseline; recent unread personal activity may
// be surfaced at first load. Unavailable sources never reset the baseline.
export function collectNewActivity(
  current: ActivityBanner[] | null,
  seen: Set<string> | null,
  pathname: string,
  includeInitial = false,
): { seen: Set<string> | null; fresh: ActivityBanner[] } {
  if (current === null) return { seen, fresh: [] };
  const ids = new Set(current.map((item) => item.id));
  const fresh = seen === null && !includeInitial ? [] : current.filter((item) => !seen?.has(item.id) && !isCurrentActivityDestination(pathname, item.href));
  if (seen) for (const id of seen) ids.add(id);
  // Bound memory; newest snapshot IDs are inserted first and retained.
  return { seen: new Set([...ids].slice(0, 300)), fresh };
}

/** Keep received alerts while hidden; revalidate against successful snapshots. */
export function mergeActivityQueue(
  previous: ActivityBanner[],
  fresh: ActivityBanner[],
  snapshot: ActivityBannerSnapshot,
) {
  const validIds = new Set([...(snapshot.notifications ?? []), ...(snapshot.posts ?? [])].map((item) => item.id));
  return [...fresh, ...previous.filter((item) => {
    const unavailable = item.kind === "post" ? snapshot.posts === null : snapshot.notifications === null;
    return (unavailable || validIds.has(item.id)) && !fresh.some((next) => next.id === item.id);
  })].slice(0, 3);
}

/** Store IDs only, scoped to this account and browser tab; no message content. */
export function activitySeenKey(userId: string) {
  return `ptahx-activity-seen:${userId}`;
}

export function loadSeenNotifications(userId: string): Set<string> | null {
  try {
    const raw = sessionStorage.getItem(activitySeenKey(userId));
    if (!raw) return null;
    const ids: unknown = JSON.parse(raw);
    return Array.isArray(ids) ? new Set(ids.filter((id): id is string => typeof id === "string" && id.startsWith("notification:")).slice(0, 300)) : null;
  } catch { return null; }
}

export function saveSeenNotifications(userId: string, seen: Set<string> | null) {
  if (!seen) return;
  try { sessionStorage.setItem(activitySeenKey(userId), JSON.stringify([...seen].slice(0, 300))); }
  catch { /* storage may be unavailable */ }
}
