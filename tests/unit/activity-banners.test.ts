import { describe, expect, it } from "vitest";
import { collectNewActivity, isCurrentActivityDestination, mergeActivityQueue, type ActivityBanner } from "@/lib/notifications/activity-banners";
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
  it("can surface recent unread personal activity on first load without replaying connection posts", () => {
    const initial = collectNewActivity([message], null, "/app", true);
    expect(initial.fresh).toEqual([message]);
    expect(collectNewActivity([post], null, "/app").fresh).toEqual([]);
    expect(collectNewActivity([message], initial.seen, "/app", true).fresh).toEqual([]);
    expect(collectNewActivity([message], null, "/app/messages/c1", true).fresh).toEqual([]);
  });

  it("keeps a hidden-tab alert for foreground display, then removes read or expired records", () => {
    const queue = mergeActivityQueue([], [message], { notifications: [message], posts: [] });
    expect(queue).toEqual([message]);
    expect(mergeActivityQueue(queue, [], { notifications: [message], posts: [] })).toEqual([message]);
    expect(mergeActivityQueue(queue, [], { notifications: null, posts: [] })).toEqual([message]);
    expect(mergeActivityQueue(queue, [], { notifications: [], posts: [] })).toEqual([]);
    expect(mergeActivityQueue(queue, [message], { notifications: [message], posts: [] })).toEqual([message]);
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
