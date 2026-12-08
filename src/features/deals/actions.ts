"use server";

import type { Prisma } from "@/generated/prisma/client";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getPrisma } from "@/lib/db/prisma";
import { hasDatabaseUrl, getResolvedDataMode } from "@/lib/env";
import { writeAuditLog } from "@/lib/logging/audit";
import { reviewInputSchema } from "@/lib/deals/review-input";
import { getDeliveryApprovalDecision } from "@/features/deals/authorization";
import {
  assertEscrowTransition,
  type EscrowState,
} from "@/features/escrow/state-machine";
import { requireUser } from "@/lib/auth/session";
import { assertCanCreateDeal, assertAccountAccessWithClient } from "@/lib/account/enforcement";
import { lockUserAccount } from "@/lib/network/pair-lock";
import { hasCapability } from "@/lib/permissions/capabilities";

const deliverySchema = z.object({
  dealId: z.string().cuid(),
  milestoneId: z.string().cuid(),
  notes: z.string().trim().min(1).max(2000),
  title: z.string().trim().min(1).max(140),
});

const approvalSchema = z.object({
  dealId: z.string().cuid(),
  milestoneId: z.string().cuid(),
});

async function requireDealParticipant(dealId: string, userId: string) {
  const deal = await getPrisma().deal.findFirst({
    include: {
      approvals: true,
      deliveries: true,
      participants: true,
      milestones: true,
      proposal: {
        select: {
          conversationId: true,
          opportunity: { select: { title: true } },
        },
      },
      releases: true,
    },
    where: { id: dealId, participants: { some: { userId } } },
  });
  if (!deal) {
    redirect("/app?error=forbidden");
  }
  return deal;
}

type DeliveryNotice = {
  dealId: string;
  milestoneId: string;
  deliveryId: string;
  actorId: string;
  participants: { userId: string }[];
  title: string;
  body: string;
  conversation?: { id: string; eventId: string };
};

async function notifyDeliveryParticipants(tx: Prisma.TransactionClient, notice: DeliveryNotice) {
  const recipients = notice.participants.filter(participant => participant.userId !== notice.actorId);
  if (!recipients.length) return;
  await tx.notification.createMany({
    data: recipients.map(participant => ({
      userId: participant.userId,
      title: notice.title,
      body: notice.body,
      type: "DEAL_UPDATE" as const,
      actionUrl: notice.conversation
        ? `/app/messages/${notice.conversation.id}?event=${notice.conversation.eventId}`
        : `/app/deals/${notice.dealId}/deliveries`,
      metadata: {
        dealId: notice.dealId,
        milestoneId: notice.milestoneId,
        deliveryId: notice.deliveryId,
        recipientId: participant.userId,
        ...(notice.conversation ? {
          conversationId: notice.conversation.id,
          conversationEventId: notice.conversation.eventId,
        } : {}),
      },
    })),
  });
}

export async function submitDeliveryAction(formData: FormData) {
  const user = await requireUser();
  if (!hasCapability(user.roles, "deal:transition:participant")) {
    redirect("/app?error=forbidden");
  }
  const accountRestriction = await assertCanCreateDeal(user.id);
  if (accountRestriction) redirect(`/app/deals?error=${encodeURIComponent(accountRestriction)}`);
  if (getResolvedDataMode() === "mock") redirect(`/app/deals/${String(formData.get("dealId") ?? "")}?mock=true`);
  if (!hasDatabaseUrl()) redirect("/app?error=database-not-configured");

  const parsed = deliverySchema.safeParse({
    dealId: formData.get("dealId"),
    milestoneId: formData.get("milestoneId"),
    notes: formData.get("notes"),
    title: formData.get("title"),
  });
  if (!parsed.success) redirect("/app/deals?error=check-delivery-fields");
  const { dealId, milestoneId, notes, title } = parsed.data;
  const deal = await requireDealParticipant(dealId, user.id);
  const participant = deal.participants.find(
    (entry) => entry.userId === user.id,
  );
  if (
    !participant ||
    !["freelancer", "provider", "seller"].includes(
      participant.role.toLocaleLowerCase(),
    )
  ) {
    redirect(`/app/deals/${dealId}/deliveries?error=not-provider`);
  }
  const milestone = deal.milestones.find(
    (entry) => entry.id === milestoneId,
  );
  if (!milestone || milestone.status !== "IN_PROGRESS") {
    redirect(`/app/deals/${dealId}/deliveries?error=milestone-unavailable`);
  }
  if (deal.status !== "IN_PROGRESS") {
    redirect(`/app/deals/${dealId}/deliveries?error=deal-not-open`);
  }
  const next = assertEscrowTransition(deal.status as EscrowState, "submit");

  await getPrisma().$transaction(async (tx) => {
    // Claim the parent before its milestone, matching the approval lock order.
    const claimedDeal = await tx.deal.updateMany({
      data: { status: next },
      where: { id: dealId, status: deal.status },
    });
    const claimedMilestone = await tx.dealMilestone.updateMany({
      data: { status: "SUBMITTED" },
      where: { dealId, id: milestone.id, status: "IN_PROGRESS" },
    });
    if (!claimedMilestone.count || !claimedDeal.count) {
      throw new Error("Deal or milestone state changed before submission.");
    }
    const delivery = await tx.delivery.create({
      data: {
        dealId,
        milestoneId: milestone.id,
        notes,
        submitterId: user.id,
        title,
      },
    });
    await tx.escrowStatusHistory.create({
      data: {
        actorId: user.id,
        dealId,
        fromStatus: deal.status,
        reason: "Milestone delivery submitted.",
        toStatus: next,
      },
    });
    let conversation: DeliveryNotice["conversation"];
    if (deal.proposal.conversationId) {
      const event = await tx.conversationEvent.create({
        data: {
          actorId: user.id,
          conversationId: deal.proposal.conversationId,
          dealId,
          idempotencyKey: `deal:${dealId}:delivery:${delivery.id}:submitted`,
          proposalVersionId: deal.proposalVersionId,
          snapshot: {
            deliveryId: delivery.id,
            milestoneId: milestone.id,
            schemaVersion: 1,
            title,
          },
          type: "MILESTONE_SUBMITTED",
        },
      });
      await tx.conversationParticipant.updateMany({
        data: { removedAt: null },
        where: { conversationId: deal.proposal.conversationId },
      });
      conversation = { id: deal.proposal.conversationId, eventId: event.id };
      await tx.conversation.update({
        data: { updatedAt: new Date() },
        where: { id: deal.proposal.conversationId },
      });
    }
    await notifyDeliveryParticipants(tx, {
      dealId, milestoneId: milestone.id, deliveryId: delivery.id, actorId: user.id,
      participants: deal.participants,
      title: "Delivery submitted",
      body: `${user.name} submitted a delivery for ${deal.proposal.opportunity.title}.`,
      conversation,
    });
    await tx.auditLog.create({
      data: {
        action: "deal.delivery.submit",
        actorId: user.id,
        entityId: dealId,
        entityType: "deal",
        metadata: { deliveryId: delivery.id },
      },
    });
  });
  redirect(`/app/deals/${dealId}`);
}

export async function approveDeliveryAction(formData: FormData) {
  const user = await requireUser();
  if (!hasCapability(user.roles, "deal:transition:participant")) {
    redirect("/app?error=forbidden");
  }
  const accountRestriction = await assertCanCreateDeal(user.id);
  if (accountRestriction) redirect(`/app/deals?error=${encodeURIComponent(accountRestriction)}`);
  if (getResolvedDataMode() === "mock") redirect(`/app/deals/${String(formData.get("dealId") ?? "")}?mock=true`);
  if (!hasDatabaseUrl()) redirect("/app?error=database-not-configured");

  const parsed = approvalSchema.safeParse({
    dealId: formData.get("dealId"),
    milestoneId: formData.get("milestoneId"),
  });
  if (!parsed.success) redirect("/app/deals?error=invalid-approval");
  const { dealId, milestoneId } = parsed.data;
  const deal = await requireDealParticipant(dealId, user.id);
  const milestone = deal.milestones.find((entry) => entry.id === milestoneId);
  const submittedDeliveries = deal.deliveries.filter(
    (entry) => entry.milestoneId === milestoneId && entry.status === "SUBMITTED",
  );
  const delivery = submittedDeliveries[0];
  if (!milestone || milestone.status !== "SUBMITTED" || submittedDeliveries.length !== 1 || !delivery) {
    redirect(`/app/deals/${dealId}/deliveries?error=delivery-unavailable`);
  }
  const approvalDecision = getDeliveryApprovalDecision(
    deal,
    user.id,
    milestoneId,
  );
  if (!approvalDecision.allowed) {
    await writeAuditLog({
      actorId: user.id,
      action: "deal.delivery.approve.denied",
      entityId: dealId,
      entityType: "deal",
      metadata: { reason: approvalDecision.reason },
    });
    redirect(`/app/deals/${dealId}/deliveries?error=${approvalDecision.reason}`);
  }

  const reviewState = assertEscrowTransition(
    deal.status as EscrowState,
    "review",
  );
  const approvedState = assertEscrowTransition(reviewState, "approve");
  const simulatedSettlement = deal.settlementMode === "SIMULATED";
  const completedState = simulatedSettlement
    ? assertEscrowTransition(approvedState, "release")
    : approvedState;
  const hasRemainingMilestones = deal.milestones.some(
    (entry) =>
      entry.id !== milestone.id &&
      !["APPROVED", "RELEASED", "CANCELLED"].includes(entry.status),
  );
  const finalState = hasRemainingMilestones
    ? ("IN_PROGRESS" as const)
    : completedState;

  await getPrisma().$transaction(async (tx) => {
    const claimedDeal = await tx.deal.updateMany({
      data: { status: reviewState },
      where: { id: dealId, status: deal.status },
    });
    const claimedMilestone = await tx.dealMilestone.updateMany({
      data: { status: simulatedSettlement ? "RELEASED" : "APPROVED" },
      where: { dealId, id: milestone.id, status: "SUBMITTED" },
    });
    const claimedDelivery = await tx.delivery.updateMany({
      data: { status: "APPROVED" },
      where: { dealId, id: delivery.id, status: "SUBMITTED" },
    });
    if (
      !claimedDeal.count ||
      !claimedMilestone.count ||
      !claimedDelivery.count
    ) {
      throw new Error("Delivery state changed before approval.");
    }
    await tx.approval.create({
      data: {
        actorId: user.id,
        dealId,
        milestoneId: milestone.id,
        note: simulatedSettlement
          ? "Approved in simulated release flow. No real funds are collected or held by PtahX."
          : "Delivery approved. Online payment is not active; no release was recorded.",
      },
    });
    if (simulatedSettlement) {
      await tx.release.create({
        data: {
          actorId: user.id,
          amountMinor: milestone.amountMinor,
          currency: deal.currency,
          dealId,
          idempotencyKey: `release:${dealId}:milestone:${milestone.id}`,
          milestoneId: milestone.id,
        },
      });
      await tx.ledgerEntry.create({
        data: {
          amountMinor: milestone.amountMinor,
          currency: deal.currency,
          dealId,
          idempotencyKey: `ledger:release:${dealId}:milestone:${milestone.id}`,
          note: "Simulated release state only. No real funds are collected, held, transferred, or released by PtahX.",
          type: "RELEASE",
        },
      });
    }
    const finalizedDeal = await tx.deal.updateMany({
      data: { status: finalState },
      where: { id: dealId, status: reviewState },
    });
    if (!finalizedDeal.count) {
      throw new Error("Deal state changed before approval completed.");
    }
    await tx.escrowStatusHistory.createMany({
      data: [
        {
          actorId: user.id,
          dealId,
          fromStatus: deal.status,
          reason: "Delivery moved to review.",
          toStatus: reviewState,
        },
        ...(hasRemainingMilestones
          ? [
              {
                actorId: user.id,
                dealId,
                fromStatus: reviewState,
                reason:
                  "Milestone approved; remaining milestones continue in progress.",
                toStatus: finalState,
              },
            ]
          : [
              {
                actorId: user.id,
                dealId,
                fromStatus: reviewState,
                reason: "Final milestone approved.",
                toStatus: approvedState,
              },
            ]),
        ...(!hasRemainingMilestones && simulatedSettlement
          ? [
              {
                actorId: user.id,
                dealId,
                fromStatus: approvedState,
                reason:
                  "Simulated release state recorded. No real funds were released.",
                toStatus: finalState,
              },
            ]
          : []),
      ],
    });
    let conversation: DeliveryNotice["conversation"];
    if (deal.proposal.conversationId) {
      const approvalEvent = await tx.conversationEvent.create({
        data: {
          actorId: user.id,
          conversationId: deal.proposal.conversationId,
          dealId,
          idempotencyKey: `deal:${dealId}:milestone:${milestone.id}:approved`,
          proposalVersionId: deal.proposalVersionId,
          snapshot: {
            amountMinor: milestone.amountMinor.toString(),
            currency: deal.currency,
            dealStatus: finalState,
            onlinePaymentActive: false,
            milestoneId: milestone.id,
            schemaVersion: 1,
            settlementMode: deal.settlementMode,
            status: simulatedSettlement ? "RELEASED" : "APPROVED",
          },
          type: "MILESTONE_APPROVED",
        },
      });
      if (simulatedSettlement) {
        await tx.conversationEvent.create({
          data: {
            actorId: user.id,
            conversationId: deal.proposal.conversationId,
            dealId,
            idempotencyKey: `deal:${dealId}:milestone:${milestone.id}:simulated-release`,
            proposalVersionId: deal.proposalVersionId,
            snapshot: {
              amountMinor: milestone.amountMinor.toString(),
              currency: deal.currency,
              milestoneId: milestone.id,
              realFundsReleased: false,
              schemaVersion: 1,
              settlementMode: "SIMULATED",
            },
            type: "SIMULATED_RELEASE_RECORDED",
          },
        });
      }
      await tx.conversationParticipant.updateMany({
        data: { removedAt: null },
        where: { conversationId: deal.proposal.conversationId },
      });
      conversation = { id: deal.proposal.conversationId, eventId: approvalEvent.id };
      await tx.conversation.update({
        data: { updatedAt: new Date() },
        where: { id: deal.proposal.conversationId },
      });
    }
    await notifyDeliveryParticipants(tx, {
      dealId, milestoneId: milestone.id, deliveryId: delivery.id, actorId: user.id,
      participants: deal.participants,
      title: "Delivery approved",
      body: simulatedSettlement
        ? "Delivery approved and a simulated release state was recorded. No real funds were released."
        : "Delivery approved. Online payment is not active, so no release was recorded.",
      conversation,
    });
    await tx.auditLog.create({
      data: {
        action: "deal.delivery.approve",
        actorId: user.id,
        entityId: dealId,
        entityType: "deal",
        metadata: {
          settlementMode: deal.settlementMode,
          milestoneId: milestone.id,
          simulatedReleaseRecorded: simulatedSettlement,
        },
      },
    });
  });
  redirect(`/app/deals/${dealId}`);
}

export async function createReviewAction(formData: FormData) {
  const user = await requireUser();
  if (!hasCapability(user.roles, "review:create:eligible")) {
    redirect("/app?error=forbidden");
  }
  const accountRestriction = await assertCanCreateDeal(user.id);
  if (accountRestriction) redirect(`/app/deals?error=${encodeURIComponent(accountRestriction)}`);
  if (getResolvedDataMode() === "mock") redirect("/app/reviews?mock=true");
  if (!hasDatabaseUrl()) redirect("/app/reviews?error=database-not-configured");

  const parsed = reviewInputSchema.safeParse({
    dealId: formData.get("dealId"), subjectId: formData.get("subjectId"),
    rating: formData.get("rating"), title: formData.get("title"), body: formData.get("body"),
  });
  if (!parsed.success) {
    const target = z.string().cuid().safeParse(formData.get("dealId"));
    redirect(target.success ? `/app/deals/${target.data}?error=invalid-review` : "/app/deals?error=invalid-review");
  }
  const { dealId, subjectId, rating, title, body } = parsed.data;
  if (subjectId === user.id) redirect("/app/reviews?error=not-eligible");

  // Serialize eligibility with the agreement's status updates. Keep review,
  // recipient notification and audit record in the same transaction.
  await getPrisma().$transaction(async (tx) => {
    await lockUserAccount(tx, user.id);
    const restriction = await assertAccountAccessWithClient(tx, user.id, "deal");
    if (restriction) redirect("/app/reviews?error=not-eligible");
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT d.id FROM "Deal" d
      WHERE d.id = ${dealId}
        AND EXISTS (SELECT 1 FROM "DealParticipant" p WHERE p."dealId" = d.id AND p."userId" = ${user.id})
      FOR UPDATE OF d
    `;
    if (!locked.length) redirect("/app?error=forbidden");
    const eligible = await tx.deal.findFirst({
      where: {
        id: dealId,
        status: { in: ["APPROVED", "RELEASED"] },
        AND: [{ participants: { some: { userId: user.id } } }, { participants: { some: { userId: subjectId } } }],
      },
      select: { id: true },
    });
    if (!eligible) redirect("/app/reviews?error=not-eligible");

    // The unique deal/author/subject key also covers retry after a lost response.
    const created = await tx.review.createMany({
      data: [{ authorId: user.id, body, dealId, rating, subjectId, title }],
      skipDuplicates: true,
    });
    if (created.count === 1) {
      await tx.notification.create({
        data: {
          userId: subjectId,
          type: "REVIEW",
          title: "New agreement feedback",
          body: "Feedback was recorded for one of your completed agreements.",
          actionUrl: "/app/reviews",
          metadata: { dealId, recipientId: subjectId },
        },
      });
      await tx.auditLog.create({ data: {
        actorId: user.id, action: "review.create", entityId: dealId, entityType: "deal",
      } });
    }
  });
  revalidatePath(`/app/deals/${dealId}`);
  revalidatePath("/app/reviews");
  revalidatePath("/app/trust");
  revalidatePath("/app/notifications");
  redirect(`/app/deals/${dealId}?review=saved`);
}
