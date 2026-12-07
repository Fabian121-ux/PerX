import "server-only";
import { getPrisma } from "@/lib/db/prisma";
import { getAccountAccessPolicy } from "@/lib/account/enforcement";
import { parsePushSubscription } from "./push-subscription";

// No route or client currently calls this foundation. Enrollment will be
// exposed only once the sender and revocation lifecycle are implemented.
export async function registerSessionPushSubscription(userId: string, tokenHash: string, input: unknown) {
  const data = parsePushSubscription(input);
  if (!data) return { status: "invalid" } as const;
  try {
    const policy = await getAccountAccessPolicy(userId);
    if (!policy?.canAccessApplication) return { status: "denied" } as const;
    return await getPrisma().$transaction(async (tx) => {
      const session = await tx.session.findFirst({
        where: { userId, tokenHash, expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (!session) return { status: "denied" } as const;
      // Unique endpoint hash prevents moving an endpoint from another
      // account/session. Never update by endpoint alone.
      await tx.webPushSubscription.upsert({
        where: { sessionId: session.id },
        create: { ...data, sessionId: session.id },
        update: data,
        select: { id: true },
      });
      return { status: "registered" } as const;
    });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "P2002") return { status: "conflict" } as const;
    if (code === "P2003" || code === "P2025") return { status: "denied" } as const;
    // No endpoint, keys, or Prisma error payload in application logs.
    return { status: "unavailable" } as const;
  }
}

export async function revokeSessionPushSubscription(userId: string, tokenHash: string) {
  await getPrisma().webPushSubscription.deleteMany({
    where: { session: { userId, tokenHash } },
  });
}
