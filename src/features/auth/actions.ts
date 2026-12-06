"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";

import { getPrisma } from "@/lib/db/prisma";
import { evaluateAccountAccess } from "@/lib/account/enforcement";
import { writeAuditLog } from "@/lib/logging/audit";
import {
  createSession,
  destroySession,
  getCurrentUser,
} from "@/lib/auth/session";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  getResolvedDataMode,
  getSignupConfig,
  hasDatabaseUrl,
  isProductionMockModeError,
} from "@/lib/env";
import { getSafeAuthRedirect } from "@/lib/auth/redirects";
import { normalizeUsernameInput } from "@/lib/validation/username";
import { classifyError } from "@/lib/errors/taxonomy";
import { logServerDataError } from "@/lib/logging/runtime";
import {
  checkRegistrationGate,
  REGISTRATION_CLOSED_MESSAGE,
} from "@/lib/registration/status";
import {
  emailSchema,
  passwordSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/validation/auth";
import {
  redeemPasswordResetToken,
  isPasswordResetTokenRedeemable,
  hasExceededResetRequestLimit,
  issuePasswordResetToken,
} from "@/lib/auth/password-reset";
import {
  buildPasswordResetUrl,
  passwordResetDelivery,
} from "@/lib/auth/password-reset-delivery";
import {
  createEmailVerificationCode,
  EMAIL_VERIFICATION_CODE_TTL_MINUTES,
  EMAIL_VERIFICATION_RATE_WINDOW_MINUTES,
  EMAIL_VERIFICATION_ATTEMPT_WINDOW_MINUTES,
  hashEmailVerificationCode,
  hashEmailVerificationToken,
  isEmailVerificationCode,
  MAX_EMAIL_VERIFICATION_ATTEMPTS_PER_WINDOW,
  MAX_EMAIL_VERIFICATION_REQUESTS_PER_WINDOW,
  verifyEmailVerificationCode,
} from "@/lib/auth/email-verification";
import {
  deliverEmailVerification,
  isEmailVerificationDeliveryConfigured,
} from "@/lib/auth/email-verification-delivery";

export type AuthFormState = {
  fieldErrors?: Record<string, string>;
  message?: string;
  status: "idle" | "error";
  values?: Record<string, string>;
};

export type EmailVerificationFormState = {
  fieldErrors?: Record<string, string>;
  message?: string;
  status: "idle" | "error" | "success";
};

const minimumMembershipRole = {
  MEMBER: {
    description: "Basic PtahX account membership.",
    label: "Member",
  },
} as const;

function formValue(formData: FormData, name: string) {
  return String(formData.get(name) ?? "").trim();
}

function getAuthDataMode(route: string) {
  try {
    return getResolvedDataMode();
  } catch (error) {
    if (isProductionMockModeError(error)) throw error;

    logServerDataError({
      error,
      operation: "auth.data_mode",
      route,
    });
    return "unavailable" as const;
  }
}

function getSignUpValues(formData: FormData) {
  return {
    email: formValue(formData, "email").toLowerCase(),
    name: formValue(formData, "name"),
    username: normalizeUsernameInput(formValue(formData, "username")),
  };
}

function getSignInValues(formData: FormData) {
  return {
    email: formValue(formData, "email").toLowerCase(),
  };
}

function validationErrors(error: { issues: { message: string; path: PropertyKey[] }[] }) {
  return error.issues.reduce<Record<string, string>>((errors, issue) => {
    const field = issue.path[0];
    if (typeof field === "string" && !errors[field]) {
      errors[field === "termsAccepted" ? "terms" : field] = issue.message;
    }
    return errors;
  }, {});
}

function addMockQuery(path: string) {
  return path.includes("?") ? `${path}&mock=true` : `${path}?mock=true`;
}

function duplicateTargetIncludes(
  error: unknown,
  field: "email" | "username",
) {
  const err = error as { code?: string; meta?: { target?: string | string[] } };
  if (err.code !== "P2002") return false;
  const target = err.meta?.target;
  return Array.isArray(target)
    ? target.includes(field)
    : typeof target === "string" && target.includes(field);
}

type PendingEmailVerification = {
  grantId: string;
  email: string;
  expiresAt: Date;
  code: string;
} | null;

/** Schedule email work after the response and log only redacted delivery metadata. */
function scheduleEmailVerificationDelivery(
  pendingDelivery: PendingEmailVerification,
  route: "/sign-up" | "/verify-email" | "/sign-in",
) {
  after(async () => {
    if (!pendingDelivery) return;
    try {
      const outcome = await deliverEmailVerification(pendingDelivery);
      console.info("[ptahx:email-verification-delivery]", {
        provider: outcome.provider,
        reason: "reason" in outcome ? outcome.reason : undefined,
        route,
        status: outcome.status,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("[ptahx:email-verification-delivery]", {
        kind: classifyError(error),
        reason: "unknown",
        route,
        status: "failed",
        timestamp: new Date().toISOString(),
      });
    }
  });
}


/**
 * Account-bound, rate-limited one-time code issuance. Never disclose whether
 * an email exists; callers use the same neutral feedback for every outcome.
 */
async function issueVerificationCode(email: string, force = false): Promise<PendingEmailVerification> {
  if (!hasDatabaseUrl() || (
    process.env.NODE_ENV === "production" && !isEmailVerificationDeliveryConfigured()
  )) return null;
  return getPrisma().$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      select: { id: true, email: true, emailVerifiedAt: true, isActive: true },
      where: { email },
    });
    if (!user || !user.isActive || user.emailVerifiedAt) return null;
    // Serialize issuance for one account across serverless instances, so
    // concurrent resend requests cannot bypass the per-account rate limit.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${user.id}))`;
    // A fresh code from signup remains valid; another sign-in must not
    // silently invalidate it. Explicit "resend" is allowed to replace it.
    if (!force) {
      const active = await tx.emailVerificationToken.findFirst({
        select: { id: true },
        where: { userId: user.id, consumedAt: null, expiresAt: { gt: new Date() } },
      });
      if (active) return null;
    }
    const windowStart = new Date(Date.now() - EMAIL_VERIFICATION_RATE_WINDOW_MINUTES * 60_000);
    const requests = await tx.emailVerificationToken.count({
      where: { createdAt: { gt: windowStart }, userId: user.id },
    });
    if (requests >= MAX_EMAIL_VERIFICATION_REQUESTS_PER_WINDOW) return null;
    const code = createEmailVerificationCode();
    const tokenHash = await hashEmailVerificationCode(code);
    const now = new Date();
    await tx.emailVerificationToken.updateMany({
      data: { consumedAt: now },
      where: { userId: user.id, consumedAt: null },
    });
    const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_CODE_TTL_MINUTES * 60_000);
    const grant = await tx.emailVerificationToken.create({
      data: { userId: user.id, tokenHash, expiresAt },
      select: { id: true },
    });
    return { grantId: grant.id, email: user.email, expiresAt, code };
  });
}

export async function signUpAction(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const values = getSignUpValues(formData);

  try {
    if (getSignupConfig().mode === "closed") {
      return {
        message: REGISTRATION_CLOSED_MESSAGE,
        status: "error",
        values,
      };
    }
  } catch (error) {
    logServerDataError({
      error,
      operation: "auth.signup_config",
      route: "/sign-up",
    });
    return {
      message: "Account creation is temporarily unavailable. Please try again shortly.",
      status: "error",
      values,
    };
  }

  const parsed = signUpSchema.safeParse({
    confirmPassword: formData.get("confirmPassword"),
    email: formData.get("email"),
    name: formData.get("name"),
    password: formData.get("password"),
    termsAccepted: formData.get("terms") === "on",
    username: formData.get("username"),
  });

  if (!parsed.success) {
    return {
      fieldErrors: validationErrors(parsed.error),
      message: "Please check your details and try again.",
      status: "error",
      values,
    };
  }

  const mode = getAuthDataMode("/sign-up");

  if (mode === "mock") redirect("/app/profile/setup?mock=true");
  if (mode === "unavailable" || !hasDatabaseUrl()) {
    return {
      message: "Account creation is temporarily unavailable. Please try again shortly.",
      status: "error",
      values,
    };
  }

  // Never create a public account that cannot receive its activation link.
  // A production registration must not create an account that cannot
  // receive its activation link. Local development can use the console mail
  // provider so browser tests can exercise the registration workflow offline.
  if (
    process.env.NODE_ENV === "production" &&
    !isEmailVerificationDeliveryConfigured()
  ) {
    return {
      message: "Email verification is temporarily unavailable. Please try again later.",
      status: "error",
      values,
    };
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const verificationCode = createEmailVerificationCode();
  const verificationHash = await hashEmailVerificationCode(verificationCode);

  let createdUserId: string;
  let pendingVerification: Exclude<PendingEmailVerification, null>;
  try {
    const prisma = getPrisma();
    const transactionResult = await prisma.$transaction(async (tx) => {
      const registrationGate = await checkRegistrationGate(
        tx as unknown as Parameters<typeof checkRegistrationGate>[0],
      );
      if (!registrationGate.allowed) {
        return {
          message: registrationGate.message,
          status: "registration-error" as const,
        };
      }

      const existing = await tx.user.findFirst({
        select: { email: true, username: true },
        where: {
          OR: [
            { email: parsed.data.email },
            { username: parsed.data.username },
          ],
        },
      });

      if (existing?.email === parsed.data.email) {
        return {
          fieldErrors: { email: "An account with this email already exists." },
          message: "Please use another email or sign in.",
          status: "field-error" as const,
        };
      }

      if (existing?.username === parsed.data.username) {
        return {
          fieldErrors: { username: "This username is already taken." },
          message: "Please choose another username.",
          status: "field-error" as const,
        };
      }

      const memberRole = await tx.role.upsert({
        create: {
          description: minimumMembershipRole.MEMBER.description,
          label: minimumMembershipRole.MEMBER.label,
          name: "MEMBER",
        },
        update: {},
        where: { name: "MEMBER" },
      });

      const user = await tx.user.create({
        data: {
          accountClassification: "PUBLIC_BETA_USER",
          email: parsed.data.email,
          emailVerifiedAt: null,
          verificationStatus: "PENDING",
          name: parsed.data.name,
          passwordHash,
          username: parsed.data.username,
          profile: {
            create: {
              biography: "Profile setup is in progress.",
              headline: "New PtahX member",
              location: "Remote",
              isDiscoverable: true,
              profileCompleteness: 30,
            },
          },
          roles: {
            create: [{ roleId: memberRole.id }],
          },
        },
        select: { id: true },
      });

      // Persist the signup welcome as a personal system notification. It is
      // also surfaced in the member's News log after the welcome dialog closes.
      await tx.notification.create({
        data: {
          body: "Welcome to PtahX. Explore the ecosystem, discover opportunities, build meaningful connections and use the Service Center whenever you need help. Your getting-started guide is always available from the app.",
          title: "Welcome to PtahX",
          type: "SYSTEM",
          userId: user.id,
        },
      });

      const expiresAt = new Date(
        Date.now() + EMAIL_VERIFICATION_CODE_TTL_MINUTES * 60_000,
      );
      const grant = await tx.emailVerificationToken.create({
        data: {
          expiresAt,
          tokenHash: verificationHash,
          userId: user.id,
        },
        select: { id: true },
      });

      return {
        grantId: grant.id,
        email: parsed.data.email,
        expiresAt,
        status: "created" as const,
        code: verificationCode,
        userId: user.id,
      };
    });

    if (transactionResult.status === "registration-error") {
      return {
        message: transactionResult.message,
        status: "error",
        values,
      };
    }

    if (transactionResult.status === "field-error") {
      return {
        fieldErrors: transactionResult.fieldErrors as unknown as Record<
          string,
          string
        >,
        message: transactionResult.message,
        status: "error",
        values,
      };
    }

    createdUserId = transactionResult.userId;
    pendingVerification = {
      grantId: transactionResult.grantId,
      email: transactionResult.email,
      expiresAt: transactionResult.expiresAt,
      code: transactionResult.code,
    };
  } catch (error: unknown) {
    if (duplicateTargetIncludes(error, "email")) {
      return {
        fieldErrors: { email: "An account with this email already exists." },
        message: "Please use another email or sign in.",
        status: "error",
        values,
      };
    }
    if (duplicateTargetIncludes(error, "username")) {
      return {
        fieldErrors: { username: "This username is already taken." },
        message: "Please choose another username.",
        status: "error",
        values,
      };
    }

    logServerDataError({
      error,
      operation: "auth.sign_up",
      route: "/sign-up",
    });
    return {
      message: "Account creation is temporarily unavailable. Please try again shortly.",
      status: "error",
      values,
    };
  }

  await writeAuditLog({
    actorId: createdUserId,
    action: "auth.sign_up",
    entityId: createdUserId,
    entityType: "user",
  });
  scheduleEmailVerificationDelivery(pendingVerification, "/sign-up");
  redirect(`/verify-email?status=sent&email=${encodeURIComponent(parsed.data.email)}`);
}

export async function signInAction(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const values = getSignInValues(formData);
  const nextPath = getSafeAuthRedirect(formData.get("next"));
  const mode = getAuthDataMode("/sign-in");

  if (mode === "mock") redirect(addMockQuery(nextPath));
  if (mode === "unavailable" || !hasDatabaseUrl()) {
    return {
      message: "The authentication service is temporarily unavailable. Please try again.",
      status: "error",
      values,
    };
  }

  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      fieldErrors: validationErrors(parsed.error),
      message: "The email or password you entered is incorrect.",
      status: "error",
      values,
    };
  }

  let user;
  try {
    user = await getPrisma().user.findUnique({
      where: { email: parsed.data.email },
    });
  } catch (error: unknown) {
    logServerDataError({
      error,
      operation: "auth.sign_in.lookup",
      route: "/sign-in",
    });
    return {
      message: "The authentication service is temporarily unavailable. Please try again.",
      status: "error",
      values,
    };
  }

  if (
    !user ||
    !(await verifyPassword(parsed.data.password, user.passwordHash))
  ) {
    return {
      message: "The email or password you entered is incorrect.",
      status: "error",
      values,
    };
  }

  // Keep the existing internal administrator sign-in path intact. New public
  // accounts must confirm ownership of their email before authentication.
  if (
    !user.emailVerifiedAt &&
    user.accountClassification !== "INTERNAL_ADMIN"
  ) {
    let pendingCode: PendingEmailVerification = null;
    try {
      pendingCode = await issueVerificationCode(parsed.data.email);
    } catch (error) {
      logServerDataError({ error, operation: "auth.email_code.sign_in", route: "/sign-in" });
    }
    scheduleEmailVerificationDelivery(pendingCode, "/sign-in");
    redirect(`/verify-email?email=${encodeURIComponent(parsed.data.email)}&status=${pendingCode ? "sent" : "pending"}`);
  }

  const access = evaluateAccountAccess(user);
  if (!access.canAuthenticate) {
    try {
      await writeAuditLog({
        action: "auth.sign_in_blocked_by_enforcement",
        actorId: user.id,
        entityId: user.id,
        entityType: "user",
        metadata: { reasonCode: access.reasonCode },
      });
    } catch {
      // A denied sign-in must not reveal internal audit infrastructure failures.
    }
    return {
      message:
        user.bannedAt || user.deactivatedAt
          ? "Access to this account is unavailable."
          : !user.isActive
            ? "This account is deactivated. Contact support if you believe this is a mistake."
            : access.publicExplanation ?? "This account is currently restricted.",
      status: "error",
      values,
    };
  }

  try {
    await createSession(user.id);
  } catch (error) {
    logServerDataError({
      error,
      operation: "auth.sign_in.session",
      route: "/sign-in",
    });
    return {
      message: "The authentication service is temporarily unavailable. Please try again.",
      status: "error",
      values,
    };
  }

  try {
    await writeAuditLog({
      actorId: user.id,
      action: "auth.sign_in",
      entityId: user.id,
      entityType: "user",
    });
  } catch (error) {
    // The session has already been committed. An unexpected audit failure
    // must not strand the user on a sign-in form with a valid session.
    logServerDataError({ error, operation: "auth.sign_in.audit", route: "/sign-in" });
  }
  redirect(nextPath);
}


/**
 * Verify a six-digit code plus its account email. Keep old link redemption
 * available briefly for emails issued before the rollout; new emails use
 * code-only verification.
 */
export async function verifyEmailAction(
  state: EmailVerificationFormState,
  formData: FormData,
): Promise<EmailVerificationFormState> {
  const code = formValue(formData, "code");
  if (!code) {
    if (formValue(formData, "token")) return verifyLegacyEmailLinkAction(state, formData);
    return { message: "Enter the six-digit code from your email.", status: "error" };
  }
  const email = formValue(formData, "email").toLowerCase();
  if (!emailSchema.safeParse(email).success || !isEmailVerificationCode(code)) {
    return { message: "Enter your email and a six-digit code.", status: "error" };
  }
  if (!hasDatabaseUrl()) {
    return { message: "Verification is temporarily unavailable.", status: "error" };
  }

  let verifiedUserId: string | null = null;
  try {
    verifiedUserId = await getPrisma().$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        select: { id: true, isActive: true, emailVerifiedAt: true },
        where: { email },
      });
      if (!user || !user.isActive || user.emailVerifiedAt) return null;
      // Serialize competing guesses: without an account-scoped DB lock,
      // parallel attempts could all read the same count and bypass the cap.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${user.id}))`;

      // Each failed guess is counted in the database, not in ephemeral
      // serverless memory. A code can only be guessed five times per window.
      const windowStart = new Date(Date.now() - EMAIL_VERIFICATION_ATTEMPT_WINDOW_MINUTES * 60_000);
      const attempts = await tx.auditLog.count({
        where: {
          action: "auth.email_code_attempt",
          actorId: user.id,
          createdAt: { gt: windowStart },
        },
      });
      if (attempts >= MAX_EMAIL_VERIFICATION_ATTEMPTS_PER_WINDOW) return null;

      const grant = await tx.emailVerificationToken.findFirst({
        select: { id: true, tokenHash: true, expiresAt: true, consumedAt: true },
        where: { userId: user.id, consumedAt: null },
        orderBy: { createdAt: "desc" },
      });
      const matchesHash = Boolean(
        grant &&
        grant.expiresAt > new Date() &&
        await verifyEmailVerificationCode(code, grant.tokenHash),
      );
      // Use a fresh timestamp after waiting for the account lock and comparing
      // the code hash. An expired code must not become valid during processing.
      const now = new Date();
      const matches = Boolean(grant && matchesHash && grant.expiresAt > now);
      await tx.auditLog.create({
        data: {
          action: "auth.email_code_attempt",
          actorId: user.id,
          entityId: user.id,
          entityType: "user",
          metadata: { successful: matches },
        },
      });
      if (!grant || !matches) return null;

      const claimed = await tx.emailVerificationToken.updateMany({
        data: { consumedAt: now },
        where: { id: grant.id, consumedAt: null, expiresAt: { gt: now } },
      });
      if (claimed.count !== 1) return null;

      await tx.user.update({
        data: { emailVerifiedAt: now, verificationStatus: "VERIFIED" },
        where: { id: user.id },
      });
      await tx.emailVerificationToken.updateMany({
        data: { consumedAt: now },
        where: { userId: user.id, consumedAt: null },
      });
      return user.id;
    });
  } catch (error) {
    logServerDataError({ error, operation: "auth.email_code.verify", route: "/verify-email" });
    return { message: "Verification is temporarily unavailable. Try again.", status: "error" };
  }

  if (!verifiedUserId) {
    return { message: "Code incorrect, expired, or too many attempts. Request a new code if needed.", status: "error" };
  }
  try {
    await writeAuditLog({
      action: "auth.email_verified",
      actorId: verifiedUserId,
      entityId: verifiedUserId,
      entityType: "user",
    });
  } catch (error) {
    logServerDataError({ error, operation: "auth.email_code.audit", route: "/verify-email" });
  }
  try {
    await createSession(verifiedUserId);
  } catch (error) {
    logServerDataError({ error, operation: "auth.email_code.session", route: "/verify-email" });
    redirect("/sign-in?verified=1");
  }
  redirect("/app");
}

async function verifyLegacyEmailLinkAction(
  _state: EmailVerificationFormState,
  formData: FormData,
): Promise<EmailVerificationFormState> {
  const token = formValue(formData, "token");
  if (!token || token.length > 256) {
    return { message: "This verification link is invalid or has expired.", status: "error" };
  }
  if (!hasDatabaseUrl()) {
    return { message: "Email verification is temporarily unavailable.", status: "error" };
  }

  const tokenHash = hashEmailVerificationToken(token);
  const now = new Date();
  type VerificationResult =
    | { ok: false }
    | { ok: true; userId: string; alreadyVerified: boolean };
  let result: VerificationResult;
  try {
    result = await getPrisma().$transaction(async (tx) => {
      const grant = await tx.emailVerificationToken.findUnique({
        select: { id: true, userId: true },
        where: { tokenHash },
      });
      if (!grant) return { ok: false as const };

      const claimed = await tx.emailVerificationToken.updateMany({
        data: { consumedAt: now },
        where: {
          consumedAt: null,
          expiresAt: { gt: now },
          id: grant.id,
        },
      });
      if (!claimed.count) {
        const existing = await tx.user.findUnique({
          select: { emailVerifiedAt: true },
          where: { id: grant.userId },
        });
        return existing?.emailVerifiedAt
          ? { ok: true as const, userId: grant.userId, alreadyVerified: true }
          : { ok: false as const };
      }

      await tx.user.update({
        data: {
          emailVerifiedAt: now,
          verificationStatus: "VERIFIED",
        },
        where: { id: grant.userId },
      });
      await tx.emailVerificationToken.updateMany({
        data: { consumedAt: now },
        where: {
          consumedAt: null,
          userId: grant.userId,
        },
      });
      return { ok: true as const, userId: grant.userId, alreadyVerified: false };
    });

  } catch (error) {
    logServerDataError({
      error,
      operation: "auth.email_verification",
      route: "/verify-email",
    });
    return {
      message: "We could not verify this email right now. Please try again.",
      status: "error",
    };
  }

  if (!result.ok) {
    return {
      message: "This verification link is invalid or has expired. Request a new one below.",
      status: "error",
    };
  }

  if (!result.alreadyVerified) {
    try {
      await writeAuditLog({
        action: "auth.email_verified",
        actorId: result.userId,
        entityId: result.userId,
        entityType: "user",
      });
    } catch (error) {
      // Audit availability must not prevent a newly verified user from entering the app.
      logServerDataError({
        error,
        operation: "auth.email_verified.audit",
        route: "/verify-email",
      });
    }

    try {
      await createSession(result.userId);
    } catch (error) {
      logServerDataError({
        error,
        operation: "auth.email_verification.session",
        route: "/verify-email",
      });
      // The address is verified; allow a normal sign-in if session creation is unavailable.
      redirect("/sign-in?verified=1");
    }

    redirect("/app");
  }

  // A previously consumed link must not create another authenticated session.
  redirect("/sign-in?verified=1");
}

/**
 * Resend a verification link without revealing whether an address is registered.
 * Three requests per account per 30 minutes are permitted.
 */
export async function resendEmailVerificationAction(
  _state: EmailVerificationFormState,
  formData: FormData,
): Promise<EmailVerificationFormState> {
  const parsed = emailSchema.safeParse(formData.get("email") ?? "");
  if (!parsed.success) {
    return {
      fieldErrors: { email: "Enter a valid email address." },
      message: "Check the email address and try again.",
      status: "error",
    };
  }

  let pendingDelivery: PendingEmailVerification = null;
  try {
    pendingDelivery = await issueVerificationCode(parsed.data, true);
  } catch (error) {
    logServerDataError({ error, operation: "auth.email_code.resend", route: "/verify-email" });
  }

  scheduleEmailVerificationDelivery(pendingDelivery, "/verify-email");
  return {
    message: "If this account still needs verification, a new six-digit code will be sent.",
    status: "success",
  };
}

export async function signOutAction() {
  const user = await getCurrentUser().catch(() => null);
  await destroySession();
  await writeAuditLog({
    actorId: user?.id,
    action: "auth.sign_out",
    entityId: user?.id,
    entityType: "session",
  });
  redirect("/sign-in?signedOut=1");
}

/**
 * Request a password reset link.
 *
 * Always redirects to the same neutral confirmation, whether or not the email
 * belongs to an account. Any branch that redirected differently - or returned
 * faster - would turn this into an email-enumeration oracle.
 *
 * The previous implementation only wrote an audit row and reset nothing, so
 * password recovery was non-functional.
 */
export async function passwordRecoveryAction(formData: FormData) {
  const parsed = emailSchema.safeParse(formData.get("email") ?? "");

  /*
   * Delivery work for THIS request, or null when there is nothing to send.
   *
   * Held in a local rather than sent immediately: the provider call is a
   * network round trip, and paying it here would mean only the known-account
   * branch was slow. That is the timing oracle the comment above warns about.
   */
  let pendingDelivery: {
    email: string;
    expiresAt: Date;
    resetUrl: string;
  } | null = null;

  if (parsed.success && hasDatabaseUrl()) {
    try {
      const user = await getPrisma().user.findUnique({
        select: { email: true, id: true, isActive: true },
        where: { email: parsed.data },
      });

      // Unknown address, deactivated account, or too many recent requests all
      // fall through to the same neutral response below.
      if (user?.isActive && !(await hasExceededResetRequestLimit(user.id))) {
        const grant = await issuePasswordResetToken({ userId: user.id });
        pendingDelivery = {
          email: user.email,
          expiresAt: grant.expiresAt,
          resetUrl: buildPasswordResetUrl(grant.token),
        };
        await writeAuditLog({
          action: "auth.password_reset_requested",
          actorId: user.id,
          entityId: user.id,
          entityType: "user",
        });
      }
    } catch (error) {
      // Never surface infrastructure failure to the requester: it would
      // distinguish "known account" from "unknown account".
      logServerDataError({
        error,
        operation: "auth.password_reset_request",
        route: "/password-recovery",
      });
    }
  }

  /*
   * Registered unconditionally, on every request, including unknown addresses
   * and rate-limited ones. The callback decides whether there is work.
   *
   * Two reasons for the uniform shape. First, `after()` runs the callback once
   * the response is committed, so provider latency is outside the
   * request-response path entirely - verified in this runtime, not assumed.
   * Second, scheduling on every branch means the registration itself is not a
   * signal; an `after()` call that only happened for real accounts would
   * reintroduce the difference it exists to remove.
   *
   * Not a bare `void deliver(...)`: an untracked promise can be killed when a
   * serverless invocation is frozen after responding, losing the mail silently.
   */
  after(async () => {
    if (!pendingDelivery) return;
    try {
      const outcome =
        await passwordResetDelivery.deliverPasswordResetLink(pendingDelivery);
      // P0-1 log shape: status and safe provider identity only. No address, no
      // token, no reset URL - a log pipeline is not a place for a credential.
      console.info("[ptahx:password-reset-delivery]", {
        provider: outcome.provider,
        reason: "reason" in outcome ? outcome.reason : undefined,
        route: "/password-recovery",
        status: outcome.status,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      // A provider that throws despite the contract must not escape into the
      // request lifecycle. The error object itself is never logged: it can
      // carry the request URL and Authorization header.
      console.error("[ptahx:password-reset-delivery]", {
        kind: classifyError(error),
        reason: "unknown",
        route: "/password-recovery",
        status: "failed",
        timestamp: new Date().toISOString(),
      });
    }
  });

  redirect("/password-recovery?status=requested");
}

export type PasswordResetFormState = {
  message?: string;
  status: "idle" | "error";
};

/**
 * Redeem a reset token and set a new password.
 *
 * The token claim, password update and session revocation commit together.
 * A failed write leaves the token usable, and a replay cannot change the
 * password twice.
 */
export async function resetPasswordAction(
  _state: PasswordResetFormState,
  formData: FormData,
): Promise<PasswordResetFormState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (password !== confirmPassword) {
    return { message: "Passwords do not match.", status: "error" };
  }
  // Same policy as registration; see `passwordSchema`.
  const parsedPassword = passwordSchema.safeParse(password);
  if (!parsedPassword.success) {
    return {
      message: parsedPassword.error.issues[0]?.message ?? "Invalid password.",
      status: "error",
    };
  }
  if (!hasDatabaseUrl()) {
    return { message: "Password reset is unavailable.", status: "error" };
  }

  if (!(await isPasswordResetTokenRedeemable(token))) {
    return {
      message: "This reset link is invalid or has expired.",
      status: "error",
    };
  }

  const passwordHash = await hashPassword(parsedPassword.data);
  const consumed = await redeemPasswordResetToken(token, passwordHash);
  if (!consumed.ok) {
    return {
      message: "This reset link is invalid or has expired.",
      status: "error",
    };
  }
  try {
    await writeAuditLog({
      action: "auth.password_reset_completed",
      actorId: consumed.userId,
      entityId: consumed.userId,
      entityType: "user",
    });
  } catch (error) {
    // The password change and session revocation already committed.
    // Do not imply that a consumed recovery link can be retried.
    logServerDataError({ error, operation: "auth.password_reset.audit", route: "/reset-password" });
  }

  redirect("/sign-in?passwordReset=1");
}
