"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { assertAccountAccessWithClient } from "@/lib/account/enforcement";
import { lockUserAccount } from "@/lib/network/pair-lock";
import { evaluatePolicy } from "@/lib/policy/enforcement";
import { requireCapabilityOrNotFound, requireUser } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";
import { classifyError } from "@/lib/errors/taxonomy";
import { hasDatabaseUrl } from "@/lib/env";
import { opportunityCategoryOptions } from "@/lib/options";
import { TRADER_GRANT_ROLE } from "@/lib/trader/access";

export type TraderApplicationFormState = {
  fieldErrors?: Record<string, string>;
  message?: string;
  status: "error" | "idle";
};

/**
 * Kept short on purpose.
 *
 * Four answers, none of them sensitive. There is no verification requirement in
 * the product that would justify collecting identity documents, so none are
 * requested. Normal applications are checked automatically.
 */
const applicationSchema = z.object({
  applicantKind: z.enum(["INDIVIDUAL", "BUSINESS"]),
  experience: z
    .string()
    .trim()
    .min(30, "Tell us a little more - at least 30 characters.")
    .max(600),
  headline: z
    .string()
    .trim()
    .min(10, "Describe what you want to trade in at least 10 characters.")
    .max(140),
  tradeCategory: z
    .string()
    .trim()
    .refine(
      (value) =>
        opportunityCategoryOptions.some((option) => option.value === value),
      "Choose a category from the list.",
    ),
});

function fieldErrorsFromIssues(error: {
  issues: { message: string; path: PropertyKey[] }[];
}) {
  return error.issues.reduce<Record<string, string>>((errors, issue) => {
    const field = issue.path[0];
    if (typeof field === "string" && !errors[field]) {
      errors[field] = issue.message;
    }
    return errors;
  }, {});
}

/**
 * Convert a failed database call into the form state the action already returns.
 *
 * `unstable_rethrow` runs first and is load-bearing. `redirect()` and
 * `notFound()` are implemented as thrown errors, so a catch that did not
 * re-throw them would convert a redirect into a rendered error message - which
 * for the APPROVED branch means an approved applicant silently stays on the
 * form. The framework's own predicate is used rather than a hand-rolled digest
 * check, because those go stale: Next 16 changed the `notFound()` digest, and
 * one such check in this repo had been dead ever since.
 *
 * The copy mirrors the admin decision path: it says what did NOT happen, and
 * claims no cause it has not established.
 */
function unavailable(
  error: unknown,
  operation: "findUnique" | "upsert",
): TraderApplicationFormState {
  unstable_rethrow(error);

  // Redacted by construction: a classification and a route, never the message,
  // stack or Prisma metadata.
  console.error("[ptahx:trader-application-submit]", {
    digest:
      typeof error === "object" && error !== null && "digest" in error
        ? String((error as { digest?: unknown }).digest ?? "")
        : undefined,
    kind: classifyError(error),
    route: "/app/trader",
    timestamp: new Date().toISOString(),
  });
  void operation;

  return {
    message:
      "Your application could not be sent. Nothing was changed, so you can try again.",
    status: "error",
  };
}

/**
 * Automatic approval is a transaction: current eligibility, application status,
 * the existing CLIENT capability grant, and the audit record commit together.
 * Legacy pending applications may be activated using their stored answers.
 */
export async function submitTraderApplicationAction(
  _previous: TraderApplicationFormState,
  formData: FormData,
): Promise<TraderApplicationFormState> {
  const user = await requireUser();
  if (!hasDatabaseUrl()) {
    return { message: "Applications are temporarily unavailable. Please try again.", status: "error" };
  }

  const activateExisting = formData.get("activateExisting") === "true";
  const submitted = applicationSchema.safeParse({
    applicantKind: formData.get("applicantKind"),
    experience: formData.get("experience"),
    headline: formData.get("headline"),
    tradeCategory: formData.get("tradeCategory"),
  });

  if (!activateExisting && !submitted.success) {
    const fieldErrors = fieldErrorsFromIssues(submitted.error);
    const count = Object.keys(fieldErrors).length;
    return {
      fieldErrors,
      message: count === 1
        ? "We could not send this yet. 1 answer needs your attention."
        : `We could not send this yet. ${count} answers need your attention.`,
      status: "error",
    };
  }

  let outcome: "approved" | "already-approved" | "needs-changes" | { error: string };
  try {
    outcome = await getPrisma().$transaction(async (tx) => {
      await lockUserAccount(tx, user.id);
      const existing = await tx.traderApplication.findUnique({
        select: { status: true, applicantKind: true, experience: true, headline: true, tradeCategory: true },
        where: { userId: user.id },
      });
      if (existing?.status === "APPROVED") return "already-approved" as const;
      if (existing?.status === "SUSPENDED" || existing?.status === "REJECTED") {
        return { error: existing.status === "SUSPENDED"
          ? "Trading access is suspended on this account. Contact support to appeal."
          : "Trading access was declined. Contact support to appeal." };
      }
      if (existing?.status === "PENDING_REVIEW" && !activateExisting) {
        return { error: "This application is already under review. Refresh to activate your existing application." };
      }
      if (activateExisting && existing?.status !== "PENDING_REVIEW") {
        return { error: "Refresh to see your current application status." };
      }

      const answers = activateExisting ? applicationSchema.safeParse(existing) : submitted;
      if (!answers.success) {
        return { error: "Your existing answers need updating. Contact support to update your application." };
      }

      const account = await tx.user.findUnique({
        select: { emailVerifiedAt: true },
        where: { id: user.id },
      });
      if (!account?.emailVerifiedAt) return { error: "Verify your email before activating trading access." };
      const restriction = await assertAccountAccessWithClient(tx, user.id, "publish");
      if (restriction) return { error: restriction };

      const policy = evaluatePolicy({
        actorId: user.id,
        entityType: "opportunity",
        content: [answers.data.headline, answers.data.experience].join("\n"),
      });
      const approved = policy.outcome === "ALLOW";
      const status = approved ? "APPROVED" : "NEEDS_CHANGES";
      const reviewerNote = approved ? null : "Some answers need revision before trading access can be activated. Please review the platform guidelines and update your application.";
      const now = new Date();

      const application = await tx.traderApplication.upsert({
        create: { ...answers.data, status, submittedAt: now, decidedAt: now, reviewerNote, userId: user.id },
        update: { ...answers.data, status, submittedAt: now, decidedAt: now, reviewerId: null, reviewerNote },
        where: { userId: user.id },
      });

      if (approved) {
        const role = await tx.role.upsert({
          create: {
            description: `${TRADER_GRANT_ROLE} capability set.`,
            label: TRADER_GRANT_ROLE.toLowerCase().replaceAll("_", " "),
            name: TRADER_GRANT_ROLE,
          },
          update: {},
          where: { name: TRADER_GRANT_ROLE },
        });
        await tx.userRole.createMany({
          data: [{ roleId: role.id, userId: user.id }],
          skipDuplicates: true,
        });
      }

      await tx.auditLog.create({
        data: {
          action: approved ? "system.trader_application.approved" : "system.trader_application.needs_changes",
          actorId: user.id,
          entityId: user.id,
          entityType: "user",
          metadata: {
            applicationId: application.id,
            decisionSource: "automatic",
            policyVersion: "trader-eligibility-v1",
            policyOutcome: policy.outcome,
          },
        },
      });
      return approved ? "approved" as const : "needs-changes" as const;
    });
  } catch (error) {
    return unavailable(error, "upsert");
  }

  if (typeof outcome === "object") return { status: "error", message: outcome.error };
  revalidatePath("/app", "layout");
  revalidatePath("/app/trader");
  revalidatePath("/admin/trader-applications");
  redirect(`/app/trader?status=${outcome}`);
}

const decisionSchema = z.object({
  applicationId: z.string().min(1),
  decision: z.enum(["APPROVED", "NEEDS_CHANGES", "REJECTED", "SUSPENDED"]),
  reviewerNote: z.string().trim().max(600).optional(),
});

/**
 * Record a reviewer decision and, on approval, grant the capability.
 *
 * Gated on `users:manage` - the same capability that governs other account-level
 * administrative changes. Everything happens in one transaction so an approval
 * can never be recorded without the role that makes it meaningful, and the audit
 * row is written alongside rather than through the lossy `writeAuditLog`.
 *
 * The application row is also guarded by the status the reviewer actually saw.
 * Two admins deciding the same application concurrently therefore cannot let the
 * later request silently overwrite the earlier decision.
 */
export async function decideTraderApplicationAction(formData: FormData) {
  const admin = await requireCapabilityOrNotFound("users:manage");

  const parsed = decisionSchema.safeParse({
    applicationId: formData.get("applicationId"),
    decision: formData.get("decision"),
    reviewerNote: formData.get("reviewerNote") ?? undefined,
  });
  if (!parsed.success) throw new Error("Choose a decision to record.");

  const application = await getPrisma().traderApplication.findUnique({
    select: { id: true, status: true, userId: true },
    where: { id: parsed.data.applicationId },
  });
  if (!application) throw new Error("That application is unavailable.");
  if (
    application.status !== "PENDING_REVIEW" &&
    application.status !== "NEEDS_CHANGES"
  ) {
    throw new Error(
      "This application has already been decided. Refresh to see the latest status.",
    );
  }

  const expectedStatus = application.status;

  await getPrisma().$transaction(async (tx) => {
    await lockUserAccount(tx, application.userId);
    const updated = await tx.traderApplication.updateMany({
      data: {
        decidedAt: new Date(),
        reviewerId: admin.id,
        reviewerNote: parsed.data.reviewerNote || null,
        status: parsed.data.decision,
      },
      where: {
        id: application.id,
        status: expectedStatus,
      },
    });

    if (updated.count !== 1) {
      throw new Error("Trader application changed during review. Review it again.");
    }

    if (parsed.data.decision === "APPROVED") {
      const role = await tx.role.upsert({
        create: {
          description: `${TRADER_GRANT_ROLE} capability set.`,
          label: TRADER_GRANT_ROLE.toLowerCase().replaceAll("_", " "),
          name: TRADER_GRANT_ROLE,
        },
        update: {},
        where: { name: TRADER_GRANT_ROLE },
      });
      // Idempotent at the role-assignment layer; the guarded application state
      // still ensures only one reviewer decision can win.
      await tx.userRole.createMany({
        data: [{ roleId: role.id, userId: application.userId }],
        skipDuplicates: true,
      });
    }

    if (
      parsed.data.decision === "REJECTED" ||
      parsed.data.decision === "SUSPENDED"
    ) {
      /*
        Withdraw the granted role so creation stops at the next request - the
        server is the authority, not any client flag.

        Existing listings and deals are deliberately untouched. Losing the
        ability to publish is not a reason to destroy work that was legitimately
        created, or records a counterparty depends on.
      */
      await tx.userRole.deleteMany({
        where: {
          role: { name: TRADER_GRANT_ROLE },
          userId: application.userId,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        action: `admin.trader_application.${parsed.data.decision.toLowerCase()}`,
        actorId: admin.id,
        entityId: application.userId,
        entityType: "user",
        metadata: { applicationId: application.id },
      },
    });
  });

  revalidatePath("/admin/trader-applications");
  revalidatePath("/app/trader");
}
