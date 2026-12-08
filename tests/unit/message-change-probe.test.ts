import { beforeEach, describe, expect, it, vi } from "vitest";

const aggregateMessage = vi.fn();
const groupMessages = vi.fn();
const findManyParticipants = vi.fn();
const findFirstConversation = vi.fn();
const findManyConversation = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  getPrisma: () => ({
    conversation: {
      findFirst: findFirstConversation,
      findMany: findManyConversation,
    },
    conversationParticipant: { findMany: findManyParticipants },
    message: { aggregate: aggregateMessage, groupBy: groupMessages },
  }),
}));

const { getMessageChangeMarker, probeMessageChanges } =
  await import("@/lib/messages/change-probe");

function setConversationState({
  createdAt = new Date("2026-01-01T00:00:00Z"),
  count = 3,
  deletedAt = null,
  editedAt = null,
  lastReadAt = null,
  updatedAt = new Date("2026-01-01T00:00:00Z"),
}: {
  createdAt?: Date | null;
  count?: number;
  deletedAt?: Date | null;
  editedAt?: Date | null;
  lastReadAt?: Date | null;
  updatedAt?: Date;
}) {
  findFirstConversation.mockResolvedValue({ id: "conv-1", updatedAt });
  aggregateMessage.mockResolvedValue({
    _count: { _all: count },
    _max: { createdAt, deletedAt, editedAt },
  });

  findManyParticipants.mockResolvedValue([{ userId: "user-1", lastReadAt, typingUntil: null }]);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("message change probe", () => {
  it("returns a stable marker when nothing changes", async () => {
    setConversationState({});
    const first = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    setConversationState({});
    const second = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    expect(first.version).toBe(second.version);
    expect(first.version).not.toBe("");
  });

  it("detects a new message", async () => {
    setConversationState({});
    const before = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    setConversationState({
      count: 4,
      createdAt: new Date("2026-01-01T00:05:00Z"),
      updatedAt: new Date("2026-01-01T00:05:00Z"),
    });
    const after = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    expect(after.version).not.toBe(before.version);
  });

  it("detects a message edit", async () => {
    setConversationState({});
    const before = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    // An edit updates only the Message row, so conversation.updatedAt and the
    // message count both stay put.
    setConversationState({ editedAt: new Date("2026-01-01T00:07:00Z") });
    const after = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    expect(after.version).not.toBe(before.version);
  });

  it("detects a soft delete even though conversation.updatedAt is untouched", async () => {
    // This is the case a naive `updatedAt` marker misses: verified directly
    // against the database, deleting a message leaves the conversation row
    // unchanged. A marker that missed it would make degraded mode lossy.
    setConversationState({});
    const before = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    setConversationState({ deletedAt: new Date("2026-01-01T00:09:00Z") });
    const after = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    expect(after.version).not.toBe(before.version);
  });

  it("detects read-state movement", async () => {
    setConversationState({});
    const before = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    setConversationState({ lastReadAt: new Date("2026-01-01T00:11:00Z") });
    const after = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    expect(after.version).not.toBe(before.version);
  });

  it("detects a peer read even if the viewer already has a newer read timestamp", async () => {
    setConversationState({});
    const viewerRead = new Date("2026-01-01T00:12:00Z");
    const participants = [
      { userId: "user-1", lastReadAt: viewerRead, typingUntil: null },
      { userId: "user-2", lastReadAt: null, typingUntil: null },
    ];
    findManyParticipants.mockResolvedValue(participants);
    const before = await getMessageChangeMarker({ conversationId: "conv-1", userId: "user-1" });
    findManyParticipants.mockResolvedValue([participants[0], { ...participants[1], lastReadAt: new Date("2026-01-01T00:11:00Z") }]);
    const after = await getMessageChangeMarker({ conversationId: "conv-1", userId: "user-1" });
    expect(after.version).not.toBe(before.version);
    expect(findManyParticipants).toHaveBeenCalledWith({
      select: { userId: true, lastReadAt: true, typingUntil: true },
      orderBy: { userId: "asc" },
      where: { conversationId: "conv-1", removedAt: null },
    });
  });

  it("detects peer typing starts and stops without requiring a new message", async () => {
    setConversationState({});
    const args = { conversationId: "conv-1", userId: "user-1" };
    const before = await getMessageChangeMarker(args);
    findManyParticipants.mockResolvedValue([{ userId: "user-1", lastReadAt: null, typingUntil: new Date("2026-01-01T00:12:00Z") }]);
    const typing = await getMessageChangeMarker(args);
    expect(typing.version).not.toBe(before.version);
    setConversationState({});
    expect((await getMessageChangeMarker(args)).version).toBe(before.version);
  });

  it("reports unauthorized without disclosing existence", async () => {
    findFirstConversation.mockResolvedValue(null);
    const result = await probeMessageChanges({
      conversationId: "conv-secret",
      since: "anything",
      userId: "user-1",
    });
    expect(result.authorized).toBe(false);
    expect(result.version).toBe("");
    expect(result.changed).toBe(false);
    // No aggregate should run for a conversation the viewer cannot see.
    expect(aggregateMessage).not.toHaveBeenCalled();
    expect(findManyParticipants).not.toHaveBeenCalled();
  });

  it("treats a missing since value as changed", async () => {
    setConversationState({});
    const result = await probeMessageChanges({
      conversationId: "conv-1",
      since: null,
      userId: "user-1",
    });
    expect(result.changed).toBe(true);
  });

  it("reports unchanged when the marker matches", async () => {
    setConversationState({});
    const { version } = await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    setConversationState({});
    const result = await probeMessageChanges({
      conversationId: "conv-1",
      since: version,
      userId: "user-1",
    });
    expect(result.changed).toBe(false);
  });

  it("stays cheap: a scoped probe issues a bounded number of queries", async () => {
    setConversationState({});
    await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    const queries =
      findFirstConversation.mock.calls.length +
      findManyConversation.mock.calls.length +
      aggregateMessage.mock.calls.length +
      groupMessages.mock.calls.length +
      findManyParticipants.mock.calls.length;
    // Authorization + message aggregate + participant marker query.
    expect(queries).toBeLessThanOrEqual(3);
  });

  it("never selects message bodies or profile graphs", async () => {
    setConversationState({});
    await getMessageChangeMarker({
      conversationId: "conv-1",
      userId: "user-1",
    });
    const serialized = JSON.stringify([
      ...findFirstConversation.mock.calls,
      ...aggregateMessage.mock.calls,
      ...aggregateParticipant.mock.calls,
      ...findManyParticipants.mock.calls,
    ]);
    expect(serialized).not.toContain("body");
    expect(serialized).not.toContain("sender");
    expect(serialized).not.toContain("profile");
    expect(serialized).not.toContain("include");
  });

  it("detects older thread read changes without a global maximum masking them", async () => {
    const now = new Date("2026-01-01T00:10:00Z");
    const older = new Date("2026-01-01T00:05:00Z");
    findManyConversation.mockResolvedValue([{ id: "a", updatedAt: now }, { id: "b", updatedAt: older }]);
    groupMessages.mockResolvedValue([]);
    const rows = [
      { conversationId: "a", userId: "viewer", lastReadAt: now, removedAt: null },
      { conversationId: "b", userId: "viewer", lastReadAt: null, removedAt: null },
    ];
    findManyParticipants.mockResolvedValue(rows);
    const args = { conversationId: null, userId: "viewer" };
    const before = await getMessageChangeMarker(args);
    findManyParticipants.mockResolvedValue([rows[0], { ...rows[1], lastReadAt: older }]);
    const after = await getMessageChangeMarker(args);
    expect(after.version).not.toBe(before.version);
    expect((await getMessageChangeMarker(args)).version).toBe(after.version);
    expect(findManyParticipants).toHaveBeenCalledWith({
      select: { conversationId: true, userId: true, lastReadAt: true, removedAt: true },
      where: { conversationId: { in: ["a", "b"] } },
      orderBy: [{ conversationId: "asc" }, { userId: "asc" }],
    });
  });

  it("detects equal-size membership replacement even with identical timestamps", async () => {
    const now = new Date("2026-01-01T00:10:00Z");
    groupMessages.mockResolvedValue([]);
    findManyParticipants.mockResolvedValue([]);
    findManyConversation.mockResolvedValue([{ id: "a", updatedAt: now }, { id: "b", updatedAt: now }]);
    const args = { conversationId: null, userId: "viewer" };
    const before = await getMessageChangeMarker(args);
    findManyConversation.mockResolvedValue([{ id: "a", updatedAt: now }, { id: "c", updatedAt: now }]);
    expect((await getMessageChangeMarker(args)).version).not.toBe(before.version);
  });

  it("detects an independent older-thread message aggregate change", async () => {
    const now = new Date("2026-01-01T00:10:00Z");
    const older = new Date("2026-01-01T00:05:00Z");
    findManyConversation.mockResolvedValue([{ id: "a", updatedAt: now }, { id: "b", updatedAt: older }]);
    findManyParticipants.mockResolvedValue([]);
    const rows = [
      { conversationId: "a", _count: { _all: 1 }, _max: { createdAt: now, editedAt: now, deletedAt: null } },
      { conversationId: "b", _count: { _all: 1 }, _max: { createdAt: older, editedAt: null, deletedAt: null } },
    ];
    groupMessages.mockResolvedValue(rows);
    const args = { conversationId: null, userId: "viewer" };
    const before = await getMessageChangeMarker(args);
    groupMessages.mockResolvedValue([rows[0], { ...rows[1], _max: { ...rows[1]._max, editedAt: older } }]);
    expect((await getMessageChangeMarker(args)).version).not.toBe(before.version);
    expect(groupMessages).toHaveBeenCalledWith(expect.objectContaining({ by: ["conversationId"], where: { conversationId: { in: ["a", "b"] } } }));
  });

  it("bounds the list-scope probe to the loaded conversation window", async () => {
    findManyConversation.mockResolvedValue([
      { id: "a", updatedAt: new Date("2026-01-01T00:00:00Z") },
    ]);
    aggregateMessage.mockResolvedValue({
      _count: { _all: 1 },
      _max: { createdAt: null, deletedAt: null, editedAt: null },
    });
    groupMessages.mockResolvedValue([]);
    findManyParticipants.mockResolvedValue([]);

    await getMessageChangeMarker({ conversationId: null, userId: "user-1" });
    const call = findManyConversation.mock.calls[0]?.[0] as {
      take?: number;
    };
    expect(typeof call.take).toBe("number");
    expect(call.take).toBeLessThanOrEqual(51);
  });
});
