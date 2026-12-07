import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(), notifications: vi.fn(), posts: vi.fn(), resolve: vi.fn(), mode: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: () => ({
  notification: { findMany: mocks.notifications }, post: { findMany: mocks.posts },
}) }));
vi.mock("@/lib/notifications/action-url", () => ({ resolveNotificationActions: mocks.resolve }));
vi.mock("@/lib/env", () => ({ getResolvedDataMode: mocks.mode }));
import { GET } from "@/app/api/activity-banners/route";
const request = () => new Request("https://ptahx.test/api/activity-banners", { headers: { "x-ptahx-viewer": "viewer" } });

describe("authenticated activity banners endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user.mockResolvedValue({ id: "viewer" });
    mocks.mode.mockReturnValue("database");
    mocks.notifications.mockResolvedValue([]);
    mocks.posts.mockResolvedValue([]);
    mocks.resolve.mockResolvedValue(new Map());
  });

  it("rejects signed-out requests without querying activity", async () => {
    mocks.user.mockResolvedValue(null);
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.notifications).not.toHaveBeenCalled();
    expect(mocks.posts).not.toHaveBeenCalled();
  });

  it("limits message alerts to authorized destinations and connection posts to visible accounts", async () => {
    mocks.notifications.mockResolvedValue([
      { id: "n1", type: "NEW_MESSAGE", body: "Member sent you a message." },
      { id: "n2", type: "NEW_MESSAGE", body: "Blocked member sent you a message." },
    ]);
    mocks.resolve.mockResolvedValue(new Map([
      ["n1", { available: true, href: "/app/messages/c1?message=m1" }],
      ["n2", { available: false, reason: "unavailable" }],
    ]));
    mocks.posts.mockResolvedValue([{ id: "p1", author: { name: "Connection" } }]);
    const response = await GET(request());
    const body = await response.json();
    expect(body.notifications).toHaveLength(1);
    expect(body.notifications[0]).toMatchObject({ notificationId: "n1", href: "/app/messages/c1?message=m1" });
    expect(body.posts[0]).toMatchObject({ href: "/posts/p1", body: "Connection shared an update." });
    expect(mocks.notifications).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: "viewer", readAt: null, createdAt: { gte: expect.any(Date) } }), take: 12,
    }));
    expect(mocks.posts).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: "PUBLISHED", moderationStatus: "APPROVED", deletedAt: null,
        author: expect.objectContaining({
          id: { not: "viewer" }, profile: { is: { isDiscoverable: true } },
          blocksMade: { none: { blockedUserId: "viewer" } },
          blocksReceived: { none: { blockerUserId: "viewer" } },
          AND: [{ OR: [
            { connectionsSent: { some: expect.objectContaining({ receiverId: "viewer", status: "ACCEPTED" }) } },
            { connectionsReceived: { some: expect.objectContaining({ requesterId: "viewer", status: "ACCEPTED" }) } },
          ] }],
        }),
      }), take: 12,
    }));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("includes eligible system announcements and broadcasts with private generic copy", async () => {
    mocks.notifications.mockResolvedValue([
      { id: "system-1", type: "SYSTEM", body: "Private announcement" },
      { id: "broadcast-1", type: "BROADCAST", body: "Broadcast body" },
    ]);
    const body = await (await GET(request())).json();
    expect(body.notifications).toEqual([
      { id: "notification:system-1", notificationId: "system-1", kind: "activity", title: "PtahX announcement", body: "Open News to view this announcement.", href: "/app/news" },
      { id: "notification:broadcast-1", notificationId: "broadcast-1", kind: "activity", title: "PtahX announcement", body: "Open News to view this announcement.", href: "/app/news" },
    ]);
    const where = mocks.notifications.mock.calls[0][0].where;
    expect(where.OR[1]).toEqual({
      userId: "viewer",
      OR: [
        { broadcast: { is: { OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }], sentAt: { not: null } } }, broadcastId: { not: null }, type: "BROADCAST" },
        { broadcastId: null, type: "SYSTEM" },
      ],
    });
  });

  it("rejects a stale tab before reading a different account", async () => {
    const response = await GET(new Request("https://ptahx.test/api/activity-banners", { headers: { "x-ptahx-viewer": "other" } }));
    expect(response.status).toBe(409);
    expect(mocks.notifications).not.toHaveBeenCalled();
    expect(mocks.posts).not.toHaveBeenCalled();
  });
  it("skips the posts query when connection post alerts are disabled", async () => {
    const response = await GET(new Request("https://ptahx.test/api/activity-banners?posts=0", { headers: { "x-ptahx-viewer": "viewer" } }));
    expect(response.headers.get("x-ptahx-viewer")).toBe("viewer");
    expect(await response.json()).toEqual({ notifications: [], posts: [] });
    expect(mocks.posts).not.toHaveBeenCalled();
  });
  it("isolates source failure and does not query in preview mode", async () => {
    mocks.posts.mockRejectedValueOnce(new Error("offline"));
    expect(await (await GET(request())).json()).toEqual({ notifications: [], posts: null });
    mocks.mode.mockReturnValue("mock");
    expect(await (await GET(request())).json()).toEqual({ notifications: [], posts: [] });
    expect(mocks.posts).toHaveBeenCalledTimes(1);
  });
});
