import crypto from "node:crypto";

import type { EmailDeliveryResult } from "@/lib/email/provider";
import { getEmailProvider, isEmailDeliveryConfigured } from "@/lib/email/service";
import { buildEmailVerificationEmail } from "@/lib/email/templates/email-verification";

export type EmailVerificationDeliveryOutcome = EmailDeliveryResult;

export function isEmailVerificationDeliveryConfigured() {
  return isEmailDeliveryConfigured();
}

/** Codes are emailed, never embedded in an access URL or logged. */
export async function deliverEmailVerification({
  grantId,
  email,
  expiresAt,
  code,
}: {
  grantId: string;
  email: string;
  expiresAt: Date;
  code: string;
}): Promise<EmailVerificationDeliveryOutcome> {
  const message = buildEmailVerificationEmail({ expiresAt, code });
  // Deduplicate only retries of the same persisted grant. Separate issuances
  // remain distinct even if their numeric values coincide. The provider key
  // contains neither the email address nor any code-derived material.
  const idempotencyKey = `email-code-${crypto.createHash("sha256").update(grantId).digest("hex")}`;
  return getEmailProvider().send({ ...message, idempotencyKey, to: email });
}
