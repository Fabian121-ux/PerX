import { getPrisma } from "@/lib/db/prisma";
import { buildConversationAccessWhere } from "@/lib/messages/access";

const readStateTransactionAttempts = 3;
const readStateRetryDelayMs = 25;

function isTransactionWriteConflict(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2034"
  );
}

export async function markConversationReadForUser(
  conversationId: string,
  userId: string,
  throughEntry?: { id: string; kind: "event" | "message" } | null,
) {
  const prisma = getPrisma();
  let transactionResult = false;

  for (let attempt = 0; attempt < readStateTransactionAttempts; attempt += 1) {
    try {
      transactionResult = await prisma.$transaction(
        async (tx) => {
          const conversation = await tx.conversation.findFirst({
            select: {
              participants: {
                select: { id: true, lastReadAt: true },
                where: { removedAt: null, userId },
              },
            },
            where: {
              ...buildConversationAccessWhere(userId),
              id: conversationId,
            },
          });
          const participant = conversation?.participants[0];
          if (!participant) return false;

          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id"
            FROM "ConversationParticipant"
            WHERE "id" = ${participant.id} AND "removedAt" IS NULL
            FOR UPDATE
          `;
          if (!locked.length) return false;
          // Membership may have changed while waiting for the row lock.
          const current = await tx.conversation.findFirst({
            select: { id: true },
            where: { ...buildConversationAccessWhere(userId), id: conversationId },
          });
          if (!current) return false;

          const readThroughEntry = throughEntry
            ? throughEntry.kind === "message"
              ? await tx.message.findFirst({
                  select: { createdAt: true, id: true },
                  where: { conversationId, id: throughEntry.id },
                })
              : await tx.conversationEvent.findFirst({
                  select: { createdAt: true, id: true },
                  where: { conversationId, id: throughEntry.id },
                })
            : null;
          if (throughEntry && !readThroughEntry) return false;

          const readThroughAt =
            readThroughEntry?.createdAt ?? participant.lastReadAt;

          if (readThroughAt) {
            await tx.conversationParticipant.updateMany({
              data: { lastReadAt: readThroughAt },
              where: {
                conversationId,
                OR: [
                  { lastReadAt: null },
                  { lastReadAt: { lt: readThroughAt } },
                ],
                removedAt: null,
                userId,
              },
            });
          }

          if (!readThroughEntry || !throughEntry) return true;

          // Keep cursor, receipts and notification acknowledgments atomic.
          // A failed receipt/notification write rolls the cursor back too.
          const unreadMessages = await tx.message.findMany({
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: { id: true },
            take: 100,
            where: {
              conversationId,
              OR: [
                { createdAt: { lt: readThroughEntry.createdAt } },
                { createdAt: readThroughEntry.createdAt, id: { lte: readThroughEntry.id } },
              ],
              readReceipts: { none: { userId } },
              senderId: { not: userId },
            },
          });
          if (unreadMessages.length) {
            await tx.messageReadReceipt.createMany({
              data: unreadMessages.map(message => ({ messageId: message.id, userId })),
              skipDuplicates: true,
            });
          }

          // The notification can be inserted later than its message/event.
          // Match exact acknowledged targets as well as legacy timestamp-based
          // records, without acknowledging future exact targets by time alone.
          const path = `/app/messages/${conversationId}`;
          const exactUrls = [...new Set([
            ...unreadMessages.map(message => `${path}?message=${message.id}`),
            `${path}?${throughEntry.kind}=${readThroughEntry.id}`,
          ])];
          await tx.notification.updateMany({
            data: { readAt: new Date() },
            where: {
              userId,
              readAt: null,
              type: { in: ["DEAL", "DEAL_UPDATE", "MESSAGE", "MESSAGE_REQUEST_RECEIVED", "NEW_MESSAGE", "PROPOSAL", "PROPOSAL_UPDATE"] },
              OR: [
                { actionUrl: { in: exactUrls } },
                {
                  createdAt: { lte: readThroughEntry.createdAt },
                  OR: [
                    { actionUrl: path },
                    { actionUrl: { startsWith: `${path}?` } },
                    { metadata: { path: ["conversationId"], equals: conversationId } },
                  ],
                  // Exact targets already outside the acknowledged set must
                  // not be cleared just because their timestamp ties.
                  NOT: [
                    { actionUrl: { startsWith: `${path}?message=` }, createdAt: { equals: readThroughEntry.createdAt } },
                    { actionUrl: { startsWith: `${path}?event=` }, createdAt: { equals: readThroughEntry.createdAt } },
                  ],
                },
              ],
            },
          });
          return true;
        },
        { isolationLevel: "ReadCommitted", timeout: 30_000 },
      );
      break;
    } catch (error) {
      const finalAttempt = attempt === readStateTransactionAttempts - 1;
      if (!isTransactionWriteConflict(error) || finalAttempt) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, readStateRetryDelayMs * (attempt + 1)),
      );
    }
  }
  return transactionResult;
}
