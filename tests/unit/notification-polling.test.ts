import { describe, expect, it } from "vitest";
import { ACTIVITY_VIEWER_HEADER, matchesActivityViewer, isUnreadCounts, retryDelayMs, unreadChannelName } from "@/lib/notifications/polling";
describe("notification polling contract", () => {
  it("binds requests to the current viewer without trusting a header for authorization", () => {
    const request = new Request("https://ptahx.test/api/unread-counts", { headers: { [ACTIVITY_VIEWER_HEADER]: "viewer-a" } });
    expect(matchesActivityViewer(request, "viewer-a")).toBe(true);
    expect(matchesActivityViewer(request, "viewer-b")).toBe(false);
    expect(matchesActivityViewer(new Request("https://ptahx.test"), "viewer-b")).toBe(true);
    expect(unreadChannelName("viewer-a")).not.toBe(unreadChannelName("viewer-b"));
  });
  it("rejects malformed badge snapshots without treating them as zero", () => {
    const valid = { generalActivity: 2, pendingConnectionRequests: 1, unreadConversations: 0, unreadNews: 3 };
    expect(isUnreadCounts(valid)).toBe(true);
    for (const invalid of [null, [], {}, { ...valid, unreadNews: -1 }, { ...valid, generalActivity: "0" }, { ...valid, unreadConversations: Infinity }, { ...valid, pendingConnectionRequests: 0.5 }]) {
      expect(isUnreadCounts(invalid)).toBe(false);
    }
  });
  it("backs off exponentially and respects longer Retry-After limits", () => {
    expect(retryDelayMs(1)).toBe(30_000);
    expect(retryDelayMs(2)).toBe(60_000);
    expect(retryDelayMs(100)).toBe(300_000);
    expect(retryDelayMs(1, "120")).toBe(120_000);
    expect(retryDelayMs(1, "86400")).toBe(86_400_000);
    expect(retryDelayMs(1, "Wed, 02 Dec 2026 12:02:00 GMT", Date.parse("2026-12-02T12:00:00Z"))).toBe(120_000);
    expect(retryDelayMs(1, "invalid")).toBe(30_000);
  });
});
