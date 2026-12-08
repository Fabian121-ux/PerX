// Client/server contract for account-bound activity snapshots. The expected
// viewer is never an authorization credential; the authenticated session is.
export const ACTIVITY_VIEWER_HEADER = "x-ptahx-viewer";
export function matchesActivityViewer(request: Request, viewerId: string) {
  const expected = request.headers.get(ACTIVITY_VIEWER_HEADER);
  return expected === null || expected === viewerId;
}
export function retryDelayMs(failures: number, retryAfter: string | null = null, now = Date.now()) {
  const exponential = Math.min(300_000, 30_000 * 2 ** Math.max(0, Math.min(4, failures - 1)));
  const requested = retryAfter === null ? 0 : /^\d+$/.test(retryAfter.trim())
    ? Number(retryAfter.trim()) * 1000
    : Date.parse(retryAfter) - now;
  return Math.max(exponential, Number.isFinite(requested) ? requested : 0);
}
export function unreadChannelName(userId: string) {
  return `ptahx-unread-counts:${userId}`;
}

import type { UnreadCounts } from "@/lib/data/unread-counts";

const countKeys = ["generalActivity", "pendingConnectionRequests", "unreadConversations", "unreadNews"] as const;
export function isUnreadCounts(value: unknown): value is UnreadCounts {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return countKeys.every(key => typeof record[key] === "number" && Number.isSafeInteger(record[key]) && record[key] >= 0);
}
