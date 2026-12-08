import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connectionCount: vi.fn(),
  notificationCount: vi.fn(),
  queryRaw: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  getPrisma: () => ({
    $queryRaw: mocks.queryRaw,
    connection: { count: mocks.connectionCount },
    notification: { count: mocks.notificationCount },
  }),
}));

import {
  GENERAL_ACTIVITY_EXCLUDED_NOTIFICATION_TYPES,
  getUnreadCounts,
  getUnreadCountSnapshot,
} from "@/lib/data/unread-counts";

describe("unread count query contract", () => {
  const now = new Date("2026-07-31T12:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    mocks.queryRaw.mockResolvedValue([{ count: 3n }]);
    mocks.connectionCount.mockResolvedValue(4);
    mocks.notificationCount
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(5);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns four distinct database-backed concepts", async () => {
    await expect(getUnreadCounts("user-1")).resolves.toEqual({
      generalActivity: 5,
      pendingConnectionRequests: 4,
      unreadConversations: 3,
      unreadNews: 2,
    });
  });

  it("distinguishes a failed poll from a successful zero and keeps initial rendering safe", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mocks.queryRaw.mockRejectedValue(new Error("database temporarily unavailable"));
      await expect(getUnreadCountSnapshot("user-1")).resolves.toBeNull();
      await expect(getUnreadCounts("user-1")).resolves.toEqual({ generalActivity: 0, pendingConnectionRequests: 0, unreadConversations: 0, unreadNews: 0 });
    } finally { log.mockRestore(); }
  });

  it("counts conversations, pending incoming requests, active News, and isolated activity", async () => {
    await getUnreadCounts("user-1");

    const [template, ...parameters] = mocks.queryRaw.mock.calls[0] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    const sql = Array.from(template).join(" ? ");

    expect(sql).toContain('COUNT(*)');
    expect(sql).toContain('AND EXISTS (');
    expect(sql).toContain('SELECT 1 FROM "Message" m');
    expect(sql).not.toContain('JOIN "Message"');
    expect(sql).toContain('c."status" = \'ACTIVE\'');
    expect(sql).toContain('m."senderId" <>');
    expect(parameters).toEqual([
      "user-1",
      "user-1",
      "user-1",
      "user-1",
    ]);
    expect(mocks.connectionCount).toHaveBeenCalledWith({
      where: { receiverId: "user-1", status: "PENDING", requester: expect.objectContaining({ id: { not: "user-1" }, blocksMade: { none: { blockedUserId: "user-1" } }, blocksReceived: { none: { blockerUserId: "user-1" } } }) },
    });
    expect(sql).toContain('cp."removedAt" IS NULL');
    expect(sql).toContain('m."deletedAt" IS NULL');
    expect(mocks.notificationCount).toHaveBeenNthCalledWith(1, {
      where: {
        OR: [
          {
            broadcast: {
              is: {
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                sentAt: { not: null },
              },
            },
            broadcastId: { not: null },
            type: "BROADCAST",
          },
          { broadcastId: null, type: "SYSTEM" },
        ],
        readAt: null,
        userId: "user-1",
      },
    });
    expect(mocks.notificationCount).toHaveBeenNthCalledWith(2, {
      where: {
        readAt: null,
        type: {
          notIn: [...GENERAL_ACTIVITY_EXCLUDED_NOTIFICATION_TYPES],
        },
        userId: "user-1",
      },
    });
  });
});
