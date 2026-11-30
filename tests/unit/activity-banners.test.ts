import { describe, expect, it } from "vitest";
import { collectNewActivity, isCurrentActivityDestination, type ActivityBanner } from "@/lib/notifications/activity-banners";
const message = { id: "notification:1", kind: "message", title: "New message", body: "New message", href: "/app/messages/c1?message=m1" } satisfies ActivityBanner;
const post = { id: "post:1", kind: "post", title: "New connection post", body: "A connection shared an update.", href: "/posts/p1" } satisfies ActivityBanner;

describe("activity banners", () => {
  it("does not replay pre-existing alerts at first load", () => {
    const baseline = collectNewActivity([message], null, "/app");
    expect(baseline.fresh).toEqual([]);
    expect(baseline.seen?.has(message.id)).toBe(true);
    const next = collectNewActivity([post, message], baseline.seen, "/app");
    expect(next.fresh).toEqual([post]);
    expect(collectNewActivity([post, message], next.seen, "/app").fresh).toEqual([]);
  });
  it("does not interrupt the conversation the user is already reading", () => {
    expect(isCurrentActivityDestination("/app/messages/c1", message.href)).toBe(true);
    expect(isCurrentActivityDestination("/app/messages/c2", message.href)).toBe(false);
    const next = collectNewActivity([message], new Set(), "/app/messages/c1");
    expect(next.fresh).toEqual([]);
    expect(next.seen?.has(message.id)).toBe(true);
  });
  it("does not reset deduplication during partial outages", () => {
    const seen = new Set([message.id]);
    expect(collectNewActivity(null, seen, "/app")).toEqual({ seen, fresh: [] });
    expect(collectNewActivity([message], seen, "/app").fresh).toEqual([]);
  });
});
