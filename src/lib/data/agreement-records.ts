import { unstable_rethrow } from "next/navigation";
import { getPrisma } from "@/lib/db/prisma";
import { getResolvedDataMode } from "@/lib/env";
import { createCursorPage, normalizeCursorPageParams, withCursor } from "@/lib/data/cursor";
import type { Prisma } from "@/generated/prisma/client";

export async function getAgreementRecords(userId: string, mode: "completed" | "all", requestedCursor?: string) {
  const scope = `agreement-records:${userId}:${mode}`;
  if (getResolvedDataMode() === "mock") return { items: [], cursor: null, nextCursor: null, unavailable: false, preview: true };
  try {
    const { cursor, pageSize, requestedCursor: normalized } = normalizeCursorPageParams({ cursor: requestedCursor, pageSize: 20 }, scope);
    const where: Prisma.DealWhereInput = {
      participants: { some: { userId } },
      status: mode === "completed" ? { in: ["APPROVED", "RELEASED"] } : { notIn: ["DRAFT", "CANCELLED"] },
    };
    const records = await getPrisma().deal.findMany({
      where: withCursor(where, cursor, { field: "updatedAt", direction: "desc" }),
      select: { id: true, status: true, settlementMode: true, valueMinor: true, currency: true, updatedAt: true, proposal: { select: { opportunity: { select: { title: true } } } }, participants: { where: { userId }, select: { role: true } } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: pageSize + 1,
    });
    return { ...createCursorPage(records.slice(0, pageSize), { cursor: normalized, pageSize, scope, getTimestamp: (row) => row.updatedAt, hasNextPage: records.length > pageSize }), unavailable: false, preview: false };
  } catch (error) {
    unstable_rethrow(error);
    console.error("[ptahx:agreement-records] unavailable", { mode });
    return { items: [], cursor: requestedCursor ?? null, nextCursor: null, unavailable: true, preview: false };
  }
}
