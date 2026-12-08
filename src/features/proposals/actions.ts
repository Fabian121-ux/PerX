"use server";

import crypto from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getCurrentSessionTokenHash, requireUser } from "@/lib/auth/session";
import {
  assertAccountAccessWithClient,
  assertCanCreateDeal,
} from "@/lib/account/enforcement";
import { getPrisma } from "@/lib/db/prisma";
import { buildPublicOpportunityWhere } from "@/lib/data/public-opportunities";
import type { Prisma } from "@/generated/prisma/client";
import { getResolvedDataMode, hasDatabaseUrl } from "@/lib/env";
import { parseMoneyToMinor } from "@/lib/money";
import { buildConversationAccessWhere } from "@/lib/messages/access";
import { hasCapability } from "@/lib/permissions/capabilities";
import type { RoleName } from "@/lib/permissions/capabilities";
import { lockUserAccount, lockUserPairs } from "@/lib/network/pair-lock";
import {
  conversationProposalFormSchema,
  proposalFormSchema,
} from "@/lib/validation/opportunity";

const proposalVersionIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
const objectionSchema = z.object({
  reason: z.string().trim().min(10).max(1200),
  versionId: proposalVersionIdSchema,
});

function requireProposalCreateCapability(roles: RoleName[]) {
  if (!hasCapability(roles, "proposal:create")) {
    redirect("/app?error=forbidden");
  }
}

function requireProposalDecisionCapability(roles: RoleName[]) {
  if (!hasCapability(roles, "proposal:decide:received")) {
    redirect("/app?error=forbidden");
  }
}

function parseProposalForm(formData: FormData) {
  return proposalFormSchema.safeParse({
    amount: formData.get("amount"),
    deliveryDays: formData.get("deliveryDays"),
    description: formData.get("description"),
    opportunityId: formData.get("opportunityId"),
    revisions: formData.get("revisions"),
  });
}

function versionSnapshot(
  version: {
    amountMinor: bigint;
    currency: string;
    deliveryDays: number;
    description: string;
    includedRevisions: number;
    versionNumber: number;
  },
  opportunityTitle: string,
) {
  return {
    amountMinor: version.amountMinor.toString(),
    currency: version.currency,
    deliveryDays: version.deliveryDays,
    description: version.description,
    includedRevisions: version.includedRevisions,
    opportunityTitle,
    schemaVersion: 1,
    versionNumber: version.versionNumber,
  };
}

async function getOpenOpportunity(opportunityId: string, senderId: string) {
  const opportunity = await getPrisma().opportunity.findFirst({
    where: {
      ...buildPublicOpportunityWhere({ viewerId: senderId, excludeOwnerId: senderId }),
      id: opportunityId,
    },
  });
  if (!opportunity) redirect("/app/discover?error=opportunity-unavailable");
  return opportunity;
}

async function guardProposalSubmission(tx: Prisma.TransactionClient, senderId: string, opportunityId: string, ownerId: string) {
  await lockUserAccount(tx, senderId);
  await lockUserPairs(tx, senderId, [ownerId]);
  const restriction = await assertAccountAccessWithClient(tx, senderId, "deal");
  if (restriction) redirect("/app/proposals/sent?error=restricted");
  const opportunity = await tx.opportunity.findFirst({
    where: { ...buildPublicOpportunityWhere({ viewerId: senderId, excludeOwnerId: senderId }), id: opportunityId, ownerId },
    select: { id: true, currency: true, title: true },
  });
  if (!opportunity || senderId === ownerId) redirect("/app/proposals/sent?error=opportunity-unavailable");
  return opportunity;
}

async function guardNewOpportunityProposal(tx: Prisma.TransactionClient, senderId: string, opportunityId: string, ownerId: string) {
  await guardProposalSubmission(tx, senderId, opportunityId, ownerId);
  return tx.proposal.findFirst({
    where: { opportunityId, senderId, status: { in: ["DRAFT", "SENT", "COUNTERED", "ACCEPTED"] } },
    select: { id: true, conversationId: true, status: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

export type ConversationProposalResult =
  | {
      error: string;
      existingProposalHref?: string;
    }
  | {
      event: {
        actorName: string;
        createdAt: string;
        dealHref: null;
        id: string;
        proposalHref: string;
        proposalVersionId: string;
        snapshot: Record<string, unknown>;
        type: "PROPOSAL_SUBMITTED";
      };
      success: true;
    };

export async function submitConversationProposalAction(input: {
  amount: string;
  clientRequestId: string;
  conversationId: string;
  deliveryDays: number;
  description: string;
  revisions: number;
}): Promise<ConversationProposalResult> {
  const user = await requireUser();
  if (
    !hasCapability(user.roles, "proposal:create") ||
    !hasCapability(user.roles, "deal:view:participant")
  ) {
    return { error: "You cannot create Deals with this account." };
  }
  const sessionTokenHash = await getCurrentSessionTokenHash();
  if (!sessionTokenHash) return { error: "Authentication required." };
  const parsed = conversationProposalFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the proposal terms.",
    };
  }
  const restriction = await assertCanCreateDeal(user.id);
  if (restriction) return { error: restriction };
  if (getResolvedDataMode() === "mock") {
    return {
      error: "Structured proposals are unavailable in preview mode.",
    };
  }
  if (!hasDatabaseUrl()) return { error: "Database not configured." };

  try {
    const result = await getPrisma().$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))",
          `proposal-offer:${parsed.data.conversationId}`,
        );
        const conversation = await tx.conversation.findFirst({
          include: {
            opportunity: true,
            participants: true,
            proposals: {
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              select: {
                deal: { select: { id: true } },
                id: true,
                status: true,
              },
              take: 2,
              where: {
                OR: [
                  { deal: { isNot: null } },
                  {
                    status: { in: ["DRAFT", "SENT", "COUNTERED", "ACCEPTED"] },
                  },
                ],
              },
            },
          },
          where: {
            id: parsed.data.conversationId,
            participants: { some: { removedAt: null, userId: user.id } },
            status: "ACTIVE",
          },
        });
        if (!conversation) {
          return { error: "This conversation is unavailable." };
        }
        const otherParticipantIds = conversation.participants
          .map((participant) => participant.userId)
          .filter((participantId) => participantId !== user.id);
        if (
          conversation.participants.length !== 2 ||
          otherParticipantIds.length !== 1
        ) {
          return {
            error: "Structured proposals require a two-person conversation.",
          };
        }

        await lockUserAccount(tx, user.id);
        await lockUserPairs(tx, user.id, otherParticipantIds);
        const activeSession = await tx.session.findFirst({
          select: { id: true },
          where: {
            expiresAt: { gt: new Date() },
            tokenHash: sessionTokenHash,
            userId: user.id,
          },
        });
        if (!activeSession) return { error: "Authentication required." };
        const lockedRestriction = await assertAccountAccessWithClient(
          tx,
          user.id,
          "deal",
        );
        if (lockedRestriction) return { error: lockedRestriction };
        const blocked = await tx.blockedUser.findFirst({
          select: { id: true },
          where: {
            OR: otherParticipantIds.flatMap((participantId) => [
              { blockedUserId: participantId, blockerUserId: user.id },
              { blockedUserId: user.id, blockerUserId: participantId },
            ]),
          },
        });
        if (blocked) return { error: "This conversation is unavailable." };

        const existingEvent = await tx.conversationEvent.findUnique({
          select: {
            createdAt: true,
            id: true,
            proposalVersionId: true,
            snapshot: true,
          },
          where: {
            idempotencyKey: `proposal-offer:${user.id}:${parsed.data.conversationId}:${parsed.data.clientRequestId}`,
          },
        });
        if (existingEvent?.proposalVersionId) {
          return { event: existingEvent };
        }

        const opportunity = conversation.opportunityId
          ? await tx.opportunity.findFirst({
              where: {
                ...buildPublicOpportunityWhere({ viewerId: user.id, excludeOwnerId: user.id }),
                id: conversation.opportunityId,
                ownerId: otherParticipantIds[0],
              },
            })
          : null;
        if (!opportunity || opportunity.ownerId === user.id) {
          return {
            error:
              "Make a Deal is available only for an active opportunity conversation.",
          };
        }
        // The pair/account locks above serialize direct and conversation submissions.
        const existingOpportunityProposal = await tx.proposal.findFirst({
          where: { opportunityId: opportunity.id, senderId: user.id, status: { in: ["DRAFT", "SENT", "COUNTERED", "ACCEPTED"] } },
          select: { id: true },
        });
        if (existingOpportunityProposal) {
          return { error: "You already have an active proposal for this opportunity.", existingProposalHref: "/app/proposals/sent" };
        }
        if (conversation.proposals.some((proposal) => proposal.deal)) {
          return { error: "This conversation already has a Deal." };
        }
        const activeProposal = conversation.proposals.find((proposal) =>
          ["DRAFT", "SENT", "COUNTERED", "ACCEPTED"].includes(proposal.status),
        );
        if (activeProposal) {
          return {
            error: "This conversation already has an active proposal.",
            existingProposalHref: "/app/proposals/sent",
          };
        }

        let amount;
        try {
          amount = parseMoneyToMinor(parsed.data.amount, opportunity.currency);
        } catch (error) {
          return {
            error:
              error instanceof Error ? error.message : "Enter a valid amount.",
          };
        }
        const proposal = await tx.proposal.create({
          data: {
            amountMinor: amount.amountMinor,
            conversationId: conversation.id,
            currency: amount.currency,
            deliveryDays: parsed.data.deliveryDays,
            description: parsed.data.description,
            opportunityId: opportunity.id,
            revisions: parsed.data.revisions,
            senderId: user.id,
            status: "SENT",
            statusHistory: {
              create: {
                actorId: user.id,
                note: "Proposal version 1 submitted from conversation.",
                toStatus: "SENT",
              },
            },
          },
        });
        const version = await tx.proposalVersion.create({
          data: {
            amountMinor: amount.amountMinor,
            createdById: user.id,
            currency: amount.currency,
            deliveryDays: parsed.data.deliveryDays,
            description: parsed.data.description,
            includedRevisions: parsed.data.revisions,
            proposalId: proposal.id,
            status: "SUBMITTED",
            submittedAt: new Date(),
            versionNumber: 1,
          },
        });
        const snapshot = versionSnapshot(version, opportunity.title);
        const event = await tx.conversationEvent.create({
          data: {
            actorId: user.id,
            conversationId: conversation.id,
            idempotencyKey: `proposal-offer:${user.id}:${conversation.id}:${parsed.data.clientRequestId}`,
            proposalVersionId: version.id,
            snapshot,
            type: "PROPOSAL_SUBMITTED",
          },
        });
        await tx.conversationParticipant.updateMany({
          data: { removedAt: null },
          where: { conversationId: conversation.id },
        });
        await tx.notification.create({
          data: {
            actionUrl: `/app/messages/${conversation.id}?event=${event.id}`,
            body: `${user.name} submitted version 1 for ${opportunity.title}.`,
            metadata: {
              conversationEventId: event.id,
              conversationId: conversation.id,
              proposalId: proposal.id,
              proposalVersionId: version.id,
              recipientId: opportunity.ownerId,
            },
            title: "Proposal received",
            type: "PROPOSAL",
            userId: opportunity.ownerId,
          },
        });
        await tx.auditLog.create({
          data: {
            action: "proposal.version_submitted",
            actorId: user.id,
            entityId: version.id,
            entityType: "proposal_version",
            metadata: {
              conversationId: conversation.id,
              proposalId: proposal.id,
              source: "conversation_make_deal",
              versionNumber: 1,
            },
          },
        });
        await tx.conversation.update({
          data: { updatedAt: new Date() },
          where: { id: conversation.id },
        });
        return { event: { ...event, snapshot } };
      },
      { timeout: 30_000 },
    );

    if ("error" in result && typeof result.error === "string") {
      return {
        error: result.error,
        ...(result.existingProposalHref
          ? { existingProposalHref: result.existingProposalHref }
          : {}),
      };
    }
    revalidatePath("/app/messages");
    revalidatePath(`/app/messages/${parsed.data.conversationId}`);
    revalidatePath("/app/proposals/sent");
    revalidatePath("/app/proposals/received");
    revalidatePath("/app/notifications");
    return {
      event: {
        actorName: user.name,
        createdAt: result.event.createdAt.toISOString(),
        dealHref: null,
        id: result.event.id,
        proposalHref: "/app/proposals/sent",
        proposalVersionId: result.event.proposalVersionId!,
        snapshot: result.event.snapshot as Record<string, unknown>,
        type: "PROPOSAL_SUBMITTED",
      },
      success: true,
    };
  } catch (error) {
    console.error("Failed to submit conversation proposal:", error);
    return { error: "Unable to submit this proposal. Please try again." };
  }
}

export async function saveProposalDraftAction(formData: FormData) {
  const user = await requireUser();
  requireProposalCreateCapability(user.roles);
  if (getResolvedDataMode() === "mock")
    redirect("/app/proposals/sent?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/sent?error=database-not-configured");

  const parsed = parseProposalForm(formData);
  if (!parsed.success) redirect("/app/proposals/sent?error=check-fields");
  const opportunity = await getOpenOpportunity(
    parsed.data.opportunityId,
    user.id,
  );
  const amount = parseMoneyToMinor(parsed.data.amount, opportunity.currency);

  await getPrisma().$transaction(async (tx) => {
    const existing = await guardNewOpportunityProposal(tx, user.id, opportunity.id, opportunity.ownerId);
    if (existing) redirect("/app/proposals/sent?draft=existing");
    const proposal = await tx.proposal.create({
      data: {
        amountMinor: amount.amountMinor,
        currency: amount.currency,
        deliveryDays: parsed.data.deliveryDays,
        description: parsed.data.description,
        opportunityId: opportunity.id,
        revisions: parsed.data.revisions,
        senderId: user.id,
        status: "DRAFT",
        statusHistory: {
          create: {
            actorId: user.id,
            note: "Proposal draft created.",
            toStatus: "DRAFT",
          },
        },
        versions: {
          create: {
            amountMinor: amount.amountMinor,
            createdById: user.id,
            currency: amount.currency,
            deliveryDays: parsed.data.deliveryDays,
            description: parsed.data.description,
            includedRevisions: parsed.data.revisions,
            status: "DRAFT",
            versionNumber: 1,
          },
        },
      },
    });
    await tx.auditLog.create({
      data: {
        action: "proposal.draft_created",
        actorId: user.id,
        entityId: proposal.id,
        entityType: "proposal",
        metadata: { opportunityId: opportunity.id },
      },
    });
  });

  redirect("/app/proposals/sent?draft=saved");
}

export async function submitProposalAction(formData: FormData) {
  const user = await requireUser();
  requireProposalCreateCapability(user.roles);
  if (getResolvedDataMode() === "mock")
    redirect("/app/proposals/sent?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/sent?error=database-not-configured");

  const parsed = parseProposalForm(formData);
  if (!parsed.success) redirect("/app/proposals/sent?error=check-fields");
  const opportunity = await getOpenOpportunity(
    parsed.data.opportunityId,
    user.id,
  );
  const amount = parseMoneyToMinor(parsed.data.amount, opportunity.currency);

  const conversationId = await getPrisma().$transaction(async (tx) => {
    const existing = await guardNewOpportunityProposal(tx, user.id, opportunity.id, opportunity.ownerId);
    if (existing) redirect("/app/proposals/sent?draft=existing");
    const conversation = await tx.conversation.create({
      data: {
        opportunityId: opportunity.id,
        participants: {
          create: [{ userId: user.id }, { userId: opportunity.ownerId }],
        },
      },
    });
    const proposal = await tx.proposal.create({
      data: {
        amountMinor: amount.amountMinor,
        conversationId: conversation.id,
        currency: amount.currency,
        deliveryDays: parsed.data.deliveryDays,
        description: parsed.data.description,
        opportunityId: opportunity.id,
        revisions: parsed.data.revisions,
        senderId: user.id,
        status: "SENT",
        statusHistory: {
          create: {
            actorId: user.id,
            note: "Proposal version 1 submitted.",
            toStatus: "SENT",
          },
        },
      },
    });
    const version = await tx.proposalVersion.create({
      data: {
        amountMinor: amount.amountMinor,
        createdById: user.id,
        currency: amount.currency,
        deliveryDays: parsed.data.deliveryDays,
        description: parsed.data.description,
        includedRevisions: parsed.data.revisions,
        proposalId: proposal.id,
        status: "SUBMITTED",
        submittedAt: new Date(),
        versionNumber: 1,
      },
    });
    const event = await tx.conversationEvent.create({
      data: {
        actorId: user.id,
        conversationId: conversation.id,
        idempotencyKey: `proposal:${proposal.id}:version:1:submitted`,
        proposalVersionId: version.id,
        snapshot: versionSnapshot(version, opportunity.title),
        type: "PROPOSAL_SUBMITTED",
      },
    });
    await tx.conversationParticipant.updateMany({
      data: { removedAt: null },
      where: { conversationId: conversation.id },
    });
    await tx.notification.create({
      data: {
        actionUrl: `/app/messages/${conversation.id}?event=${event.id}`,
        body: `${user.name} submitted version 1 for ${opportunity.title}.`,
        metadata: {
          conversationEventId: event.id,
          conversationId: conversation.id,
          proposalId: proposal.id,
          proposalVersionId: version.id,
          recipientId: opportunity.ownerId,
        },
        title: "Proposal received",
        type: "PROPOSAL",
        userId: opportunity.ownerId,
      },
    });
    await tx.auditLog.create({
      data: {
        action: "proposal.version_submitted",
        actorId: user.id,
        entityId: version.id,
        entityType: "proposal_version",
        metadata: { proposalId: proposal.id, versionNumber: 1 },
      },
    });
    return conversation.id;
  });

  redirect(`/app/messages/${conversationId}`);
}

export async function updateProposalDraftAction(formData: FormData) {
  const user = await requireUser();
  requireProposalCreateCapability(user.roles);
  if (getResolvedDataMode() === "mock")
    redirect("/app/proposals/sent?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/sent?error=database-not-configured");

  const versionId = String(formData.get("versionId") ?? "");
  const parsedVersionId = proposalVersionIdSchema.safeParse(versionId);
  const parsed = parseProposalForm(formData);
  if (!parsedVersionId.success || !parsed.success) {
    redirect("/app/proposals/sent?error=check-fields");
  }

  const draft = await getPrisma().proposalVersion.findFirst({
    include: { proposal: { include: { opportunity: true } } },
    where: {
      id: parsedVersionId.data,
      proposal: { senderId: user.id },
      status: "DRAFT",
    },
  });
  if (!draft || draft.proposal.opportunityId !== parsed.data.opportunityId) {
    redirect("/app?error=forbidden");
  }
  if (
    draft.proposal.opportunity.status !== "PUBLISHED" ||
    draft.proposal.opportunity.moderationStatus !== "APPROVED"
  ) {
    redirect("/app/proposals/sent?error=opportunity-unavailable");
  }
  const amount = parseMoneyToMinor(
    parsed.data.amount,
    draft.proposal.opportunity.currency,
  );

  await getPrisma().$transaction(async (tx) => {
    const updatedProposal = await tx.proposal.updateMany({
      data: {
        amountMinor: amount.amountMinor,
        currency: amount.currency,
        deliveryDays: parsed.data.deliveryDays,
        description: parsed.data.description,
        revisions: parsed.data.revisions,
      },
      where: {
        deal: null,
        id: draft.proposalId,
        senderId: user.id,
        status: { in: ["DRAFT", "SENT", "COUNTERED"] },
      },
    });
    if (!updatedProposal.count) {
      throw new Error("Proposal draft is no longer editable.");
    }
    const updatedVersion = await tx.proposalVersion.updateMany({
      data: {
        amountMinor: amount.amountMinor,
        currency: amount.currency,
        deliveryDays: parsed.data.deliveryDays,
        description: parsed.data.description,
        includedRevisions: parsed.data.revisions,
      },
      where: {
        id: draft.id,
        proposal: { deal: null, senderId: user.id },
        status: "DRAFT",
      },
    });
    if (!updatedVersion.count) {
      throw new Error("Proposal draft is no longer editable.");
    }
    await tx.auditLog.create({
      data: {
        action: "proposal.draft_updated",
        actorId: user.id,
        entityId: draft.id,
        entityType: "proposal_version",
        metadata: { proposalId: draft.proposalId },
      },
    });
  });

  redirect("/app/proposals/sent?draft=updated");
}

export async function deleteProposalDraftAction(formData: FormData) {
  const user = await requireUser();
  requireProposalCreateCapability(user.roles);
  if (getResolvedDataMode() === "mock")
    redirect("/app/proposals/sent?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/sent?error=database-not-configured");

  const parsed = proposalVersionIdSchema.safeParse(formData.get("versionId"));
  if (!parsed.success) redirect("/app/proposals/sent?error=invalid-draft");
  const draft = await getPrisma().proposalVersion.findFirst({
    include: { proposal: { include: { deal: true } } },
    where: {
      id: parsed.data,
      proposal: { deal: null, senderId: user.id },
      status: "DRAFT",
    },
  });
  if (!draft || draft.proposal.deal) redirect("/app?error=forbidden");

  await getPrisma().$transaction(async (tx) => {
    if (draft.proposal.status === "DRAFT") {
      const deleted = await tx.proposal.deleteMany({
        where: {
          deal: null,
          id: draft.proposalId,
          senderId: user.id,
          status: "DRAFT",
        },
      });
      if (!deleted.count) {
        throw new Error("Proposal draft is no longer deletable.");
      }
    } else {
      const deleted = await tx.proposalVersion.deleteMany({
        where: {
          id: draft.id,
          proposal: { deal: null, senderId: user.id },
          status: "DRAFT",
        },
      });
      if (!deleted.count) {
        throw new Error("Proposal draft is no longer deletable.");
      }
    }
    await tx.auditLog.create({
      data: {
        action: "proposal.draft_deleted",
        actorId: user.id,
        entityId: draft.id,
        entityType: "proposal_version",
        metadata: { proposalId: draft.proposalId },
      },
    });
  });

  redirect("/app/proposals/sent?draft=deleted");
}

export async function submitProposalDraftAction(formData: FormData) {
  const user = await requireUser();
  requireProposalCreateCapability(user.roles);
  if (getResolvedDataMode() === "mock")
    redirect("/app/proposals/sent?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/sent?error=database-not-configured");

  const parsedVersionId = proposalVersionIdSchema.safeParse(
    formData.get("versionId"),
  );
  const parsed = parseProposalForm(formData);
  if (!parsedVersionId.success || !parsed.success) {
    redirect("/app/proposals/sent?error=check-fields");
  }
  const draft = await getPrisma().proposalVersion.findFirst({
    include: {
      milestones: { orderBy: { position: "asc" } },
      proposal: { include: { opportunity: true } },
      supersedes: true,
    },
    where: {
      id: parsedVersionId.data,
      proposal: {
        deal: null,
        senderId: user.id,
        status: { in: ["DRAFT", "SENT", "COUNTERED"] },
      },
      status: "DRAFT",
    },
  });
  if (!draft || draft.proposal.opportunityId !== parsed.data.opportunityId) {
    redirect("/app?error=forbidden");
  }
  if (
    draft.proposal.opportunity.status !== "PUBLISHED" ||
    draft.proposal.opportunity.moderationStatus !== "APPROVED"
  ) {
    redirect("/app/proposals/sent?error=opportunity-unavailable");
  }
  const conversationId = await getPrisma().$transaction(async (tx) => {
    const opportunity = await guardProposalSubmission(tx, user.id, draft.proposal.opportunityId, draft.proposal.opportunity.ownerId);
    // Re-read the current draft under the same account/pair locks as direct
    // submission. A stale form must not resurrect a withdrawn/submitted draft.
    const current = await tx.proposalVersion.findFirst({
      where: {
        id: draft.id,
        status: "DRAFT",
        proposal: {
          id: draft.proposalId,
          opportunityId: opportunity.id,
          senderId: user.id,
          deal: null,
          status: { in: ["DRAFT", "SENT", "COUNTERED"] },
        },
      },
      select: { proposal: { select: { conversationId: true, status: true } } },
    });
    if (!current) redirect("/app/proposals/sent?error=invalid-draft");
    if (current.proposal.conversationId) {
      const existingConversation = await tx.conversation.findFirst({
        where: {
          ...buildConversationAccessWhere(user.id),
          id: current.proposal.conversationId,
          opportunityId: opportunity.id,
          AND: [
            { participants: { some: { userId: draft.proposal.opportunity.ownerId } } },
            { participants: { every: { userId: { in: [user.id, draft.proposal.opportunity.ownerId] } } } },
          ],
        },
        select: { id: true },
      });
      if (!existingConversation) redirect("/app/proposals/sent?error=opportunity-unavailable");
    }
    let amount;
    try {
      amount = parseMoneyToMinor(parsed.data.amount, opportunity.currency);
    } catch {
      redirect("/app/proposals/sent?error=check-fields");
    }
    const conversation = current.proposal.conversationId
      ? { id: current.proposal.conversationId }
      : await tx.conversation.create({
          data: {
            opportunityId: draft.proposal.opportunityId,
            participants: {
              create: [
                { userId: user.id },
                { userId: draft.proposal.opportunity.ownerId },
              ],
            },
          },
          select: { id: true },
        });
    const claimedProposal = await tx.proposal.updateMany({
      data: {
        amountMinor: amount.amountMinor,
        conversationId: conversation.id,
        currency: amount.currency,
        deliveryDays: parsed.data.deliveryDays,
        description: parsed.data.description,
        revisions: parsed.data.revisions,
        status: "SENT",
      },
      where: {
        deal: null,
        id: draft.proposalId,
        senderId: user.id,
        status: { in: ["DRAFT", "SENT", "COUNTERED"] },
      },
    });
    if (!claimedProposal.count) {
      throw new Error("Proposal is no longer available for submission.");
    }
    await tx.proposalVersion.updateMany({
      data: { status: "SUPERSEDED" },
      where: {
        id: { not: draft.id },
        proposalId: draft.proposalId,
        status: "SUBMITTED",
      },
    });
    const claimedVersion = await tx.proposalVersion.updateMany({
      data: {
        amountMinor: amount.amountMinor,
        currency: amount.currency,
        deliveryDays: parsed.data.deliveryDays,
        description: parsed.data.description,
        includedRevisions: parsed.data.revisions,
        status: "SUBMITTED",
        submittedAt: new Date(),
      },
      where: {
        id: draft.id,
        proposal: { deal: null, senderId: user.id },
        status: "DRAFT",
      },
    });
    if (!claimedVersion.count) {
      throw new Error("Proposal draft is no longer editable.");
    }
    const submittedVersion = await tx.proposalVersion.findUniqueOrThrow({
      where: { id: draft.id },
    });
    await tx.proposalStatusHistory.create({
      data: {
        actorId: user.id,
        fromStatus: current.proposal.status,
        note: `Proposal version ${draft.versionNumber} submitted.`,
        proposalId: draft.proposalId,
        toStatus: "SENT",
      },
    });
    const event = await tx.conversationEvent.create({
      data: {
        actorId: user.id,
        conversationId: conversation.id,
        idempotencyKey: `proposal:${draft.proposalId}:version:${draft.versionNumber}:submitted`,
        proposalVersionId: draft.id,
        snapshot: versionSnapshot(
          submittedVersion,
          opportunity.title,
        ),
        type: draft.supersedesVersionId
          ? "PROPOSAL_REVISION_SUBMITTED"
          : "PROPOSAL_SUBMITTED",
      },
    });
    await tx.conversationParticipant.updateMany({
      data: { removedAt: null },
      where: { conversationId: conversation.id },
    });
    await tx.notification.create({
      data: {
        actionUrl: `/app/messages/${conversation.id}?event=${event.id}`,
        body: `${user.name} submitted version ${draft.versionNumber} for ${opportunity.title}.`,
        metadata: {
          conversationEventId: event.id,
          conversationId: conversation.id,
          proposalId: draft.proposalId,
          proposalVersionId: draft.id,
          recipientId: draft.proposal.opportunity.ownerId,
        },
        title: draft.supersedesVersionId
          ? "Proposal revised"
          : "Proposal received",
        type: "PROPOSAL_UPDATE",
        userId: draft.proposal.opportunity.ownerId,
      },
    });
    await tx.auditLog.create({
      data: {
        action: "proposal.version_submitted",
        actorId: user.id,
        entityId: draft.id,
        entityType: "proposal_version",
        metadata: {
          proposalId: draft.proposalId,
          versionNumber: draft.versionNumber,
        },
      },
    });
    await tx.conversation.update({
      data: { updatedAt: new Date() },
      where: { id: conversation.id },
    });
    return conversation.id;
  });

  redirect(`/app/messages/${conversationId}`);
}

export async function raiseProposalObjectionAction(formData: FormData) {
  const user = await requireUser();
  requireProposalDecisionCapability(user.roles);
  if (getResolvedDataMode() === "mock")
    redirect("/app/proposals/received?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/received?error=database-not-configured");

  const parsed = objectionSchema.safeParse({
    reason: formData.get("reason"),
    versionId: formData.get("versionId"),
  });
  if (!parsed.success)
    redirect("/app/proposals/received?error=check-objection");
  const version = await getPrisma().proposalVersion.findFirst({
    include: { proposal: { include: { opportunity: true } } },
    where: { id: parsed.data.versionId, status: "SUBMITTED" },
  });
  if (
    !version ||
    version.proposal.opportunity.ownerId !== user.id ||
    !version.proposal.conversationId
  ) {
    redirect("/app?error=forbidden");
  }

  await getPrisma().$transaction(async (tx) => {
    const claimed = await tx.proposal.updateMany({
      data: { status: "COUNTERED" },
      where: {
        deal: null,
        id: version.proposalId,
        opportunity: { ownerId: user.id },
        status: { in: ["SENT", "COUNTERED"] },
        versions: {
          some: { id: version.id, status: "SUBMITTED" },
        },
      },
    });
    if (!claimed.count) {
      throw new Error("Proposal version is no longer open for objections.");
    }
    await tx.proposalStatusHistory.create({
      data: {
        actorId: user.id,
        fromStatus: version.proposal.status,
        note: `Objection raised against version ${version.versionNumber}.`,
        proposalId: version.proposalId,
        toStatus: "COUNTERED",
      },
    });
    const event = await tx.conversationEvent.create({
      data: {
        actorId: user.id,
        conversationId: version.proposal.conversationId!,
        idempotencyKey: `proposal:${version.proposalId}:objection:${crypto.randomUUID()}`,
        proposalVersionId: version.id,
        snapshot: {
          reason: parsed.data.reason,
          schemaVersion: 1,
          versionNumber: version.versionNumber,
        },
        type: "PROPOSAL_OBJECTION_RAISED",
      },
    });
    await tx.conversationParticipant.updateMany({
      data: { removedAt: null },
      where: { conversationId: version.proposal.conversationId! },
    });
    await tx.notification.create({
      data: {
        actionUrl: `/app/messages/${version.proposal.conversationId}?event=${event.id}`,
        body: `An objection was raised against proposal version ${version.versionNumber}.`,
        metadata: {
          conversationEventId: event.id,
          conversationId: version.proposal.conversationId,
          proposalId: version.proposalId,
          proposalVersionId: version.id,
          recipientId: version.proposal.senderId,
        },
        title: "Proposal needs revision",
        type: "PROPOSAL_UPDATE",
        userId: version.proposal.senderId,
      },
    });
    await tx.auditLog.create({
      data: {
        action: "proposal.objection_raised",
        actorId: user.id,
        entityId: version.id,
        entityType: "proposal_version",
        metadata: { proposalId: version.proposalId },
      },
    });
    await tx.conversation.update({
      data: { updatedAt: new Date() },
      where: { id: version.proposal.conversationId! },
    });
  });

  redirect(`/app/messages/${version.proposal.conversationId}`);
}

export async function createProposalRevisionAction(formData: FormData) {
  const user = await requireUser();
  requireProposalCreateCapability(user.roles);
  if (getResolvedDataMode() === "mock")
    redirect("/app/proposals/sent?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/sent?error=database-not-configured");

  const parsed = proposalVersionIdSchema.safeParse(formData.get("versionId"));
  if (!parsed.success) redirect("/app/proposals/sent?error=invalid-version");
  const source = await getPrisma().proposalVersion.findFirst({
    include: { milestones: { orderBy: { position: "asc" } }, proposal: true },
    where: {
      id: parsed.data,
      proposal: { senderId: user.id },
      status: "SUBMITTED",
    },
  });
  if (!source || !["SENT", "COUNTERED"].includes(source.proposal.status)) {
    redirect("/app?error=forbidden");
  }

  const existingDraft = await getPrisma().proposalVersion.findFirst({
    select: { id: true },
    where: { proposalId: source.proposalId, status: "DRAFT" },
  });
  if (existingDraft) redirect("/app/proposals/sent?error=draft-exists");
  await getPrisma().$transaction(async (tx) => {
    const claimed = await tx.proposal.updateMany({
      data: { updatedAt: new Date() },
      where: {
        deal: null,
        id: source.proposalId,
        senderId: user.id,
        status: { in: ["SENT", "COUNTERED"] },
        versions: { some: { id: source.id, status: "SUBMITTED" } },
      },
    });
    if (!claimed.count) {
      throw new Error("Proposal version is no longer available for revision.");
    }
    const concurrentDraft = await tx.proposalVersion.findFirst({ select: { id: true }, where: { proposalId: source.proposalId, status: "DRAFT" } });
    if (concurrentDraft) redirect("/app/proposals/sent?draft=existing");
    const latest = await tx.proposalVersion.aggregate({
      _max: { versionNumber: true },
      where: { proposalId: source.proposalId },
    });
    const revision = await tx.proposalVersion.create({
      data: {
        amountMinor: source.amountMinor,
        createdById: user.id,
        currency: source.currency,
        deliveryDays: source.deliveryDays,
        description: source.description,
        includedRevisions: source.includedRevisions,
        milestones: {
          create: source.milestones.map((milestone) => ({
            amountMinor: milestone.amountMinor,
            description: milestone.description,
            dueInDays: milestone.dueInDays,
            position: milestone.position,
            title: milestone.title,
          })),
        },
        proposalId: source.proposalId,
        status: "DRAFT",
        supersedesVersionId: source.id,
        versionNumber: (latest._max.versionNumber ?? source.versionNumber) + 1,
      },
    });
    await tx.auditLog.create({
      data: {
        action: "proposal.revision_draft_created",
        actorId: user.id,
        entityId: revision.id,
        entityType: "proposal_version",
        metadata: {
          proposalId: source.proposalId,
          supersedesVersionId: source.id,
        },
      },
    });
  });

  redirect("/app/proposals/sent?draft=revision-created");
}

export async function rejectProposalAction(formData: FormData) {
  const user = await requireUser();
  requireProposalDecisionCapability(user.roles);
  if (getResolvedDataMode() === "mock")
    redirect("/app/proposals/received?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/received?error=database-not-configured");

  const parsed = proposalVersionIdSchema.safeParse(formData.get("versionId"));
  if (!parsed.success)
    redirect("/app/proposals/received?error=invalid-version");
  const version = await getPrisma().proposalVersion.findFirst({
    include: { proposal: { include: { opportunity: true } } },
    where: { id: parsed.data, status: "SUBMITTED" },
  });
  if (
    !version ||
    version.proposal.opportunity.ownerId !== user.id ||
    !version.proposal.conversationId
  ) {
    redirect("/app?error=forbidden");
  }

  await getPrisma().$transaction(async (tx) => {
    const claimedProposal = await tx.proposal.updateMany({
      data: { status: "REJECTED" },
      where: {
        deal: null,
        id: version.proposalId,
        opportunity: { ownerId: user.id },
        status: { in: ["SENT", "COUNTERED"] },
        versions: { some: { id: version.id, status: "SUBMITTED" } },
      },
    });
    if (!claimedProposal.count) {
      throw new Error("Proposal version is no longer available.");
    }
    const claimedVersion = await tx.proposalVersion.updateMany({
      data: { status: "REJECTED" },
      where: { id: version.id, status: "SUBMITTED" },
    });
    if (!claimedVersion.count) {
      throw new Error("Proposal version is no longer available.");
    }
    await tx.proposalVersion.updateMany({
      data: { status: "WITHDRAWN" },
      where: {
        id: { not: version.id },
        proposalId: version.proposalId,
        status: "DRAFT",
      },
    });
    await tx.proposalVersion.updateMany({
      data: { status: "SUPERSEDED" },
      where: {
        id: { not: version.id },
        proposalId: version.proposalId,
        status: "SUBMITTED",
      },
    });
    await tx.proposalStatusHistory.create({
      data: {
        actorId: user.id,
        fromStatus: version.proposal.status,
        note: `Proposal version ${version.versionNumber} rejected.`,
        proposalId: version.proposalId,
        toStatus: "REJECTED",
      },
    });
    const event = await tx.conversationEvent.create({
      data: {
        actorId: user.id,
        conversationId: version.proposal.conversationId!,
        idempotencyKey: `proposal:${version.proposalId}:version:${version.versionNumber}:rejected`,
        proposalVersionId: version.id,
        snapshot: {
          schemaVersion: 1,
          versionNumber: version.versionNumber,
        },
        type: "PROPOSAL_REJECTED",
      },
    });
    await tx.conversationParticipant.updateMany({
      data: { removedAt: null },
      where: { conversationId: version.proposal.conversationId! },
    });
    await tx.notification.create({
      data: {
        actionUrl: `/app/messages/${version.proposal.conversationId}?event=${event.id}`,
        body: `Proposal version ${version.versionNumber} was not accepted.`,
        metadata: {
          conversationEventId: event.id,
          conversationId: version.proposal.conversationId,
          proposalId: version.proposalId,
          proposalVersionId: version.id,
          recipientId: version.proposal.senderId,
        },
        title: "Proposal rejected",
        type: "PROPOSAL_UPDATE",
        userId: version.proposal.senderId,
      },
    });
    await tx.conversation.update({ where: { id: version.proposal.conversationId! }, data: { updatedAt: new Date() } });
    await tx.auditLog.create({
      data: {
        action: "proposal.version_rejected",
        actorId: user.id,
        entityId: version.id,
        entityType: "proposal_version",
        metadata: { proposalId: version.proposalId },
      },
    });
  });

  redirect(`/app/messages/${version.proposal.conversationId}`);
}

// Recover only the exact accepted version and an agreement the caller may read.
async function redirectExistingAcceptedAgreement(
  versionId: string,
  userId: string,
  returnToChat: boolean,
): Promise<never> {
  const acceptedDeal = await getPrisma().deal.findFirst({
    select: { id: true, proposal: { select: { conversationId: true } } },
    where: {
      proposalVersionId: versionId,
      proposal: { opportunity: { ownerId: userId } },
      participants: { some: { userId } },
      proposalVersion: { status: "ACCEPTED" },
    },
  });
  if (acceptedDeal) {
    const conversationId = acceptedDeal.proposal.conversationId;
    if (returnToChat && conversationId) {
      const authorizedConversation = await getPrisma().conversation.findFirst({
        select: { id: true },
        where: { ...buildConversationAccessWhere(userId), id: conversationId },
      });
      if (authorizedConversation) redirect(`/app/messages/${conversationId}`);
    }
    redirect(`/app/deals/${acceptedDeal.id}`);
  }
  redirect("/app?error=forbidden");
}

export async function acceptProposalAction(formData: FormData) {
  const user = await requireUser();
  requireProposalDecisionCapability(user.roles);
  const accountRestriction = await assertCanCreateDeal(user.id);
  if (accountRestriction) throw new Error(accountRestriction);
  if (getResolvedDataMode() === "mock")
    redirect("/app/deals/mock-deal-1?mock=true");
  if (!hasDatabaseUrl())
    redirect("/app/proposals/received?error=database-not-configured");

  const parsed = proposalVersionIdSchema.safeParse(formData.get("versionId"));
  if (!parsed.success)
    redirect("/app/proposals/received?error=invalid-version");
  const version = await getPrisma().proposalVersion.findFirst({
    include: {
      milestones: { orderBy: { position: "asc" } },
      proposal: { include: { deal: true, opportunity: true } },
    },
    where: { id: parsed.data, status: "SUBMITTED" },
  });
  if (!version) {
    return redirectExistingAcceptedAgreement(parsed.data, user.id, formData.get("returnToChat") === "true");
  }
  if (
    version.proposal.deal ||
    version.proposal.opportunity.ownerId !== user.id ||
    !version.proposal.conversationId
  ) {
    redirect("/app?error=forbidden");
  }

  const deal = await getPrisma().$transaction(
    async (tx) => {
      const claimedProposal = await tx.proposal.updateMany({
        data: { status: "ACCEPTED" },
        where: {
          deal: null,
          id: version.proposalId,
          opportunity: { ownerId: user.id },
          status: { in: ["SENT", "COUNTERED"] },
          versions: { some: { id: version.id, status: "SUBMITTED" } },
        },
      });
      // A concurrent acceptance may have won after our initial read.
      // No version or other record may be written after losing the parent claim.
      if (!claimedProposal.count) return null;
      const claimedVersion = await tx.proposalVersion.updateMany({
        data: { acceptedAt: new Date(), status: "ACCEPTED" },
        where: { id: version.id, status: "SUBMITTED" },
      });
      if (!claimedVersion.count) {
        throw new Error(
          "Proposal version is no longer available for acceptance.",
        );
      }
      await tx.proposalVersion.updateMany({
        data: { status: "WITHDRAWN" },
        where: {
          id: { not: version.id },
          proposalId: version.proposalId,
          status: "DRAFT",
        },
      });
      await tx.proposalVersion.updateMany({
        data: { status: "SUPERSEDED" },
        where: {
          id: { not: version.id },
          proposalId: version.proposalId,
          status: "SUBMITTED",
        },
      });
      await tx.proposalStatusHistory.create({
        data: {
          actorId: user.id,
          fromStatus: version.proposal.status,
          note: `Accepted immutable proposal version ${version.versionNumber}.`,
          proposalId: version.proposalId,
          toStatus: "ACCEPTED",
        },
      });
      const createdDeal = await tx.deal.create({
        data: {
          currency: version.currency,
          opportunityId: version.proposal.opportunityId,
          proposalId: version.proposalId,
          proposalVersionId: version.id,
          settlementMode: "PROVIDER_DISABLED",
          status: "IN_PROGRESS",
          valueMinor: version.amountMinor,
          participants: {
            create: [
              { role: "client", userId: version.proposal.opportunity.ownerId },
              { role: "freelancer", userId: version.proposal.senderId },
            ],
          },
          milestones: {
            create:
              version.milestones.length > 0
                ? version.milestones.map((milestone) => ({
                    amountMinor: milestone.amountMinor,
                    currency: version.currency,
                    description: milestone.description,
                    dueAt: new Date(
                      Date.now() + milestone.dueInDays * 86_400_000,
                    ),
                    status: "IN_PROGRESS",
                    title: milestone.title,
                  }))
                : [
                    {
                      amountMinor: version.amountMinor,
                      currency: version.currency,
                      description: "Complete the accepted proposal scope.",
                      dueAt: new Date(
                        Date.now() + version.deliveryDays * 86_400_000,
                      ),
                      status: "IN_PROGRESS",
                      title: "Project delivery",
                    },
                  ],
          },
          statusHistory: {
            create: {
              actorId: user.id,
              reason:
                "Accepted proposal version activated a non-custodial Deal record. Online payment is not active.",
              toStatus: "IN_PROGRESS",
            },
          },
        },
      });
      const acceptedEvent = await tx.conversationEvent.create({
        data: {
          actorId: user.id,
          conversationId: version.proposal.conversationId!,
          dealId: createdDeal.id,
          idempotencyKey: `proposal:${version.proposalId}:version:${version.versionNumber}:accepted`,
          proposalVersionId: version.id,
          snapshot: versionSnapshot(
            version,
            version.proposal.opportunity.title,
          ),
          type: "PROPOSAL_ACCEPTED",
        },
      });
      await tx.conversationEvent.create({
        data: {
          actorId: user.id,
          conversationId: version.proposal.conversationId!,
          dealId: createdDeal.id,
          idempotencyKey: `deal:${createdDeal.id}:created`,
          proposalVersionId: version.id,
          snapshot: {
            amountMinor: version.amountMinor.toString(),
            currency: version.currency,
            onlinePaymentActive: false,
            proposalVersionNumber: version.versionNumber,
            schemaVersion: 1,
            settlementMode: "PROVIDER_DISABLED",
            status: "IN_PROGRESS",
            title: version.proposal.opportunity.title,
          },
          type: "DEAL_CREATED",
        },
      });
      await tx.conversationParticipant.updateMany({
        data: { removedAt: null },
        where: { conversationId: version.proposal.conversationId! },
      });
      await tx.notification.create({
        data: {
          actionUrl: `/app/messages/${version.proposal.conversationId}?event=${acceptedEvent.id}`,
          body: `Version ${version.versionNumber} was accepted. A Deal record is ready; online payment is not active.`,
          metadata: {
            conversationEventId: acceptedEvent.id,
            conversationId: version.proposal.conversationId,
            dealId: createdDeal.id,
            proposalId: version.proposalId,
            proposalVersionId: version.id,
            recipientId: version.proposal.senderId,
          },
          title: "Proposal accepted",
          type: "DEAL",
          userId: version.proposal.senderId,
        },
      });
      await tx.auditLog.create({
        data: {
          action: "proposal.version_accepted",
          actorId: user.id,
          entityId: version.id,
          entityType: "proposal_version",
          metadata: {
            dealId: createdDeal.id,
            proposalId: version.proposalId,
            settlementMode: "PROVIDER_DISABLED",
            versionNumber: version.versionNumber,
          },
        },
      });
      await tx.conversation.update({
        data: { updatedAt: new Date() },
        where: { id: version.proposal.conversationId! },
      });
      return createdDeal;
    },
    { timeout: 30_000 },
  );

  if (!deal) {
    return redirectExistingAcceptedAgreement(parsed.data, user.id, formData.get("returnToChat") === "true");
  }

  if (formData.get("returnToChat") === "true") {
    redirect(`/app/messages/${version.proposal.conversationId}`);
  }
  redirect(`/app/deals/${deal.id}`);
}
