"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/logging/audit";
import { logServerDataError } from "@/lib/logging/runtime";

export async function dismissOnboardingChecklistAction() {
  const user = await requireUser();

  // Only the first dismissal changes the persisted timestamp. Repeated
  // requests (including another tab) must not create duplicate audit events.
  const dismissed = await getPrisma().user.updateMany({
    data: { onboardingDismissedAt: new Date() },
    where: { id: user.id, onboardingDismissedAt: null },
  });

  if (dismissed.count > 0) {
    try {
      await writeAuditLog({
        actorId: user.id,
        action: "onboarding.dismissed",
        entityId: user.id,
        entityType: "user",
      });
    } catch (error) {
      // A committed dismissal should remain successful if the audit helper
      // unexpectedly throws. Retain sanitized operational diagnostics.
      logServerDataError({ error, operation: "onboarding.dismiss.audit", route: "/app" });
    }
  }

  revalidatePath("/app");
}

