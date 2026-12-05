import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  signUpAction,
  signInAction,
  signOutAction,
  verifyEmailAction,
  resendEmailVerificationAction,
} from "@/features/auth/actions";
import { hashEmailVerificationCode } from "@/lib/auth/email-verification";
import { getResolvedDataMode, getSignupConfig, hasDatabaseUrl } from "@/lib/env";
import { getPrisma } from "@/lib/db/prisma";
import * as session from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/logging/audit";
import { logServerDataError } from "@/lib/logging/runtime";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("next/server", () => ({
  after: vi.fn((callback: () => Promise<void>) => {
    void callback();
  }),
}));

vi.mock("@/lib/auth/email-verification-delivery", () => ({
  buildEmailVerificationUrl: vi.fn((token: string) => `https://ptahx.test/verify-email?token=${token}`),
  deliverEmailVerification: vi.fn(async () => ({ provider: "resend", status: "delivered" })),
  isEmailVerificationDeliveryConfigured: vi.fn(() => true),
}));

vi.mock("@/lib/env", () => ({
  getResolvedDataMode: vi.fn(),
  getSignupConfig: vi.fn(),
  hasDatabaseUrl: vi.fn(),
  isProductionMockModeError: vi.fn(() => false),
}));

vi.mock("@/lib/db/prisma", () => ({
  getPrisma: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  createSession: vi.fn(),
  createSessionRecord: vi.fn(),
  destroySession: vi.fn(),
  getCurrentUser: vi.fn(async () => null),
  setSessionCookie: vi.fn(),
}));

vi.mock("@/lib/auth/password", () => ({
  verifyPassword: vi.fn(
    (pass, hash) => pass === "validpass" && hash === "hashed_validpass",
  ),
  hashPassword: vi.fn(() => "hashed_password"),
}));

vi.mock("@/lib/logging/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/logging/runtime")>()),
  logServerDataError: vi.fn(),
}));

vi.mock("@/lib/logging/audit", () => ({
  writeAuditLog: vi.fn(),
}));

describe("Auth Actions", () => {
  const idleState = { status: "idle" } as const;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasDatabaseUrl).mockReturnValue(true);
    vi.mocked(getResolvedDataMode).mockReturnValue("database");
    vi.mocked(getSignupConfig).mockReturnValue({
      maximumUsers: 10,
      mode: "open_beta",
    });
  });

  describe("signUpAction", () => {
    it("redirects to profile setup on mock mode without hitting DB", async () => {
      vi.mocked(getResolvedDataMode).mockReturnValue("mock");
      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "validpassword1");
      formData.set("terms", "on");

      await expect(signUpAction(idleState, formData)).rejects.toThrow(
        "REDIRECT:/app/profile/setup?mock=true",
      );
      expect(getPrisma).not.toHaveBeenCalled();
    });

    it("returns a field error when email is already used", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) =>
          callback({
            $executeRawUnsafe: vi.fn().mockResolvedValue(1),
            role: {
              upsert: vi.fn(),
            },
            user: {
              count: vi.fn().mockResolvedValue(0),
              findFirst: vi.fn().mockResolvedValue({
                email: "test@test.com",
                username: "other",
              }),
            },
          }),
        ),
        user: {
          findFirst: vi.fn(),
        },
      } as never);

      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "validpassword1");
      formData.set("terms", "on");

      await expect(signUpAction(idleState, formData)).resolves.toMatchObject({
        fieldErrors: { email: "An account with this email already exists." },
        status: "error",
      });
    });

    it("returns a field error when username is already used", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) =>
          callback({
            $executeRawUnsafe: vi.fn().mockResolvedValue(1),
            role: {
              upsert: vi.fn(),
            },
            user: {
              count: vi.fn().mockResolvedValue(0),
              findFirst: vi.fn().mockResolvedValue({
                email: "other@test.com",
                username: "test",
              }),
            },
          }),
        ),
        user: {
          findFirst: vi.fn(),
        },
      } as never);

      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "validpassword1");
      formData.set("terms", "on");

      await expect(signUpAction(idleState, formData)).resolves.toMatchObject({
        fieldErrors: { username: "This username is already taken." },
        status: "error",
      });
    });

    it("creates a pending user and redirects to email verification", async () => {
      const tx = {
        notification: {
          create: vi.fn().mockResolvedValue({ id: "welcome_notification_1" }),
        },
        emailVerificationToken: {
          create: vi.fn().mockResolvedValue({ id: "verification_1" }),
        },
        $executeRawUnsafe: vi.fn().mockResolvedValue(1),
        role: {
          upsert: vi
            .fn()
            .mockResolvedValueOnce({ id: "role_member" }),
        },
        user: {
          count: vi.fn().mockResolvedValue(0),
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({
            id: "user_1",
          }),
        },
      };
      vi.mocked(getPrisma).mockReturnValue({
        user: {
          findUnique: vi.fn().mockResolvedValue(null),
          findFirst: vi.fn().mockResolvedValue(null),
        },
        $transaction: vi.fn((callback) => callback(tx)),
      } as never);
      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "validpassword1");
      formData.set("terms", "on");
      formData.set("accountClassification", "INTERNAL_ADMIN");
      formData.set("roles", "ADMIN");

      const issuedAfter = Date.now();
      await expect(signUpAction(idleState, formData)).rejects.toThrow(
        "REDIRECT:/verify-email?status=sent&email=test%40test.com",
      );
      const expiresAt = tx.emailVerificationToken.create.mock.calls[0][0].data.expiresAt as Date;
      expect(expiresAt.getTime()).toBeGreaterThanOrEqual(issuedAfter + 30 * 60_000);
      expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
      expect(tx.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          title: "Welcome to PtahX",
          type: "SYSTEM",
          userId: "user_1",
        }),
      });
      expect(tx.emailVerificationToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "user_1",
            tokenHash: expect.any(String),
            expiresAt: expect.any(Date),
          }),
        }),
      );
      expect(session.createSessionRecord).not.toHaveBeenCalled();
      expect(session.setSessionCookie).not.toHaveBeenCalled();
      expect(tx.role.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ name: "MEMBER" }),
          where: { name: "MEMBER" },
        }),
      );
      expect(tx.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            profile: {
              create: expect.objectContaining({ isDiscoverable: true }),
            },
            accountClassification: "PUBLIC_BETA_USER",
            emailVerifiedAt: null,
            verificationStatus: "PENDING",
            roles: { create: [{ roleId: "role_member" }] },
          }),
        }),
      );
    });

    it("rejects registration when signup mode is closed", async () => {
      vi.mocked(getSignupConfig).mockReturnValue({
        maximumUsers: null,
        mode: "closed",
      });
      const formData = new FormData();
      formData.set("email", "test@test.com");

      await expect(signUpAction(idleState, formData)).resolves.toMatchObject({
        message: "Registration is currently closed.",
        status: "error",
      });
      expect(getPrisma).not.toHaveBeenCalled();
    });

    it("rejects registration when open beta capacity is full", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) =>
          callback({
            $executeRawUnsafe: vi.fn().mockResolvedValue(1),
            role: {
              upsert: vi.fn(),
            },
            user: {
              count: vi.fn().mockResolvedValue(10),
              findFirst: vi.fn(),
            },
          }),
        ),
      } as never);

      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "validpassword1");
      formData.set("terms", "on");

      await expect(signUpAction(idleState, formData)).resolves.toMatchObject({
        message:
          "The current PtahX beta group is full. Registration will reopen when more spaces become available.",
        status: "error",
      });
    });

    it("allows explicit public mode without checking beta capacity", async () => {
      vi.mocked(getSignupConfig).mockReturnValue({
        maximumUsers: null,
        mode: "public",
      });
      const tx = {
        notification: {
          create: vi.fn().mockResolvedValue({ id: "welcome_notification_2" }),
        },
        emailVerificationToken: {
          create: vi.fn().mockResolvedValue({ id: "verification_2" }),
        },
        $executeRawUnsafe: vi.fn(),
        role: {
          upsert: vi.fn().mockResolvedValueOnce({ id: "role_member" }),
        },
        user: {
          count: vi.fn(),
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: "user_1" }),
        },
      };
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) => callback(tx)),
        user: {
          findUnique: vi.fn().mockResolvedValue(null),
          findFirst: vi.fn().mockResolvedValue(null),
        },
      } as never);
      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "validpassword1");
      formData.set("terms", "on");

      await expect(signUpAction(idleState, formData)).rejects.toThrow(
        "REDIRECT:/verify-email?status=sent&email=test%40test.com",
      );
      expect(tx.emailVerificationToken.create).toHaveBeenCalled();
      expect(tx.$executeRawUnsafe).not.toHaveBeenCalled();
      expect(tx.user.count).not.toHaveBeenCalled();
    });

    it("returns an inline error when confirmation does not match", async () => {
      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "differentpassword1");
      formData.set("terms", "on");

      await expect(signUpAction(idleState, formData)).resolves.toMatchObject({
        fieldErrors: { confirmPassword: "Passwords do not match." },
        status: "error",
        values: {
          email: "test@test.com",
          name: "Ada Lovelace",
          username: "test",
        },
      });
      expect(getPrisma).not.toHaveBeenCalled();
    });

    it("requires terms acceptance before hitting the database", async () => {
      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "validpassword1");

      await expect(signUpAction(idleState, formData)).resolves.toMatchObject({
        fieldErrors: { terms: "You must accept the terms to create an account." },
        status: "error",
      });
      expect(getPrisma).not.toHaveBeenCalled();
    });

    it("returns a controlled retry message when the transaction fails", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn().mockRejectedValue(new Error("database offline")),
      } as never);

      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("name", "Ada Lovelace");
      formData.set("username", "test");
      formData.set("password", "validpassword1");
      formData.set("confirmPassword", "validpassword1");
      formData.set("terms", "on");

      await expect(signUpAction(idleState, formData)).resolves.toMatchObject({
        message:
          "Account creation is temporarily unavailable. Please try again shortly.",
        status: "error",
      });
      expect(session.setSessionCookie).not.toHaveBeenCalled();
    });
  });

  describe("signInAction", () => {
    it("redirects to invalid-credentials on incorrect password", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        user: {
          findUnique: vi
            .fn()
            .mockResolvedValue({
              id: "user_1",
              passwordHash: "hashed_wrongpass",
              isActive: true,
            }),
        },
      } as never);

      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("password", "wrongpass");

      await expect(signInAction(idleState, formData)).resolves.toMatchObject({
        message: "The email or password you entered is incorrect.",
        status: "error",
      });
    });

  it("redirects to account-deactivated if user is not active", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        user: {
          findUnique: vi
            .fn()
            .mockResolvedValue({
              id: "user_1",
              emailVerifiedAt: new Date(),
              passwordHash: "hashed_validpass",
              isActive: false,
            }),
        },
      } as never);

      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("password", "validpass");

      await expect(signInAction(idleState, formData)).resolves.toMatchObject({
        message:
          "This account is deactivated. Contact support if you believe this is a mistake.",
        status: "error",
      });
  });

    it("denies an active temporary suspension after password verification", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: "user_1",
            bannedAt: null,
            connectionRequestsRestrictedUntil: null,
            deactivatedAt: null,
            enforcementReasonPublic: "Internal case note must not leak",
            emailVerifiedAt: new Date(),
            isActive: true,
            messagingRestrictedUntil: null,
            passwordHash: "hashed_validpass",
            publishingRestrictedUntil: null,
            suspendedAt: new Date(Date.now() - 60_000),
            suspendedUntil: new Date(Date.now() + 60_000),
          }),
        },
      } as never);

      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("password", "validpass");

      await expect(signInAction(idleState, formData)).resolves.toMatchObject({
        message: "This account is currently suspended.",
        status: "error",
      });
      expect(session.createSession).not.toHaveBeenCalled();
    });

    it("requires verified email before public sign-in", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: "user_2",
            accountClassification: "PUBLIC_BETA_USER",
            emailVerifiedAt: null,
            passwordHash: "hashed_validpass",
            isActive: true,
          }),
        },
      } as never);

      const formData = new FormData();
      formData.set("email", "newuser@test.com");
      formData.set("password", "validpass");

      await expect(signInAction(idleState, formData)).rejects.toThrow(
        "REDIRECT:/verify-email?email=newuser%40test.com&status=pending",
      );
      expect(session.createSession).not.toHaveBeenCalled();
    });

    it("redirects after a successful session even if the audit helper unexpectedly throws", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: "user_1",
            emailVerifiedAt: new Date(),
            passwordHash: "hashed_validpass",
            isActive: true,
          }),
        },
      } as never);
      vi.mocked(writeAuditLog).mockRejectedValueOnce(new Error("audit unavailable"));
      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("password", "validpass");
      await expect(signInAction(idleState, formData)).rejects.toThrow("REDIRECT:/app");
      expect(session.createSession).toHaveBeenCalledTimes(1);
      expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "auth.sign_in" }));
      expect(logServerDataError).toHaveBeenCalledWith(expect.objectContaining({
        operation: "auth.sign_in.audit",
        route: "/sign-in",
      }));
    });

    it("creates session and redirects to /app on success", async () => {
      vi.mocked(getPrisma).mockReturnValue({
        user: {
          findUnique: vi
            .fn()
            .mockResolvedValue({
              id: "user_1",
              emailVerifiedAt: new Date(),
              passwordHash: "hashed_validpass",
              isActive: true,
            }),
        },
      } as never);

      const formData = new FormData();
      formData.set("email", "test@test.com");
      formData.set("password", "validpass");

      await expect(signInAction(idleState, formData)).rejects.toThrow(
        "REDIRECT:/app",
      );
      expect(session.createSession).toHaveBeenCalledWith("user_1");
    });
  });

  describe("email verification", () => {
    it("verifies the correct code, consumes it once, and creates an active session", async () => {
      const digest = await hashEmailVerificationCode("123456");
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
        user: {
          findUnique: vi.fn().mockResolvedValue({ id: "user_1", emailVerifiedAt: null, isActive: true }),
          update: vi.fn().mockResolvedValue({ id: "user_1" }),
        },
        auditLog: { count: vi.fn().mockResolvedValue(0), create: vi.fn().mockResolvedValue({}) },
        emailVerificationToken: {
          findFirst: vi.fn().mockResolvedValue({
            id: "code_1", tokenHash: digest, expiresAt: new Date(Date.now() + 20 * 60_000), consumedAt: null,
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      };
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) => callback(tx)),
      } as never);
      const formData = new FormData();
      formData.set("email", "newuser@test.com");
      formData.set("code", "123456");
      await expect(verifyEmailAction(idleState, formData)).rejects.toThrow("REDIRECT:/app");
      expect(session.createSession).toHaveBeenCalledWith("user_1");
      expect(tx.emailVerificationToken.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.user.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: "user_1" },
        data: expect.objectContaining({ verificationStatus: "VERIFIED" }),
      }));
      expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ action: "auth.email_code_attempt", metadata: { successful: true } }),
      }));
    });

    it("rejects an expired code and does not verify the account", async () => {
      const digest = await hashEmailVerificationCode("123456");
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
        user: {
          findUnique: vi.fn().mockResolvedValue({ id: "user_1", emailVerifiedAt: null, isActive: true }),
          update: vi.fn(),
        },
        auditLog: { count: vi.fn().mockResolvedValue(0), create: vi.fn().mockResolvedValue({}) },
        emailVerificationToken: {
          findFirst: vi.fn().mockResolvedValue({
            id: "expired", tokenHash: digest, expiresAt: new Date(Date.now() - 1), consumedAt: null,
          }),
          updateMany: vi.fn(),
        },
      };
      vi.mocked(getPrisma).mockReturnValue({ $transaction: vi.fn((callback) => callback(tx)) } as never);
      const data = new FormData();
      data.set("email", "newuser@test.com");
      data.set("code", "123456");
      await expect(verifyEmailAction(idleState, data)).resolves.toMatchObject({
        status: "error",
        message: expect.stringContaining("expired"),
      });
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(session.createSession).not.toHaveBeenCalled();
    });

    it("rejects a code that expires while verification is waiting for the account lock", async () => {
      const digest = await hashEmailVerificationCode("123456");
      const initial = new Date("2026-12-05T12:00:00Z");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(initial);
      try {
        const tx = {
          $queryRaw: vi.fn(async () => {
            vi.setSystemTime(new Date(initial.getTime() + 2_000));
            return [{ locked: 1 }];
          }),
          user: {
            findUnique: vi.fn().mockResolvedValue({ id: "user_1", emailVerifiedAt: null, isActive: true }),
            update: vi.fn(),
          },
          auditLog: { count: vi.fn().mockResolvedValue(0), create: vi.fn().mockResolvedValue({}) },
          emailVerificationToken: {
            findFirst: vi.fn().mockResolvedValue({
              id: "code_1", tokenHash: digest, expiresAt: new Date(initial.getTime() + 1_000), consumedAt: null,
            }),
            updateMany: vi.fn(),
          },
        };
        vi.mocked(getPrisma).mockReturnValue({ $transaction: vi.fn((callback) => callback(tx)) } as never);
        const data = new FormData();
        data.set("email", "newuser@test.com");
        data.set("code", "123456");
        await expect(verifyEmailAction(idleState, data)).resolves.toMatchObject({ status: "error" });
        expect(tx.emailVerificationToken.updateMany).not.toHaveBeenCalled();
        expect(tx.user.update).not.toHaveBeenCalled();
        expect(session.createSession).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("caps code guesses at five per five minutes even across server instances", async () => {
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
        user: { findUnique: vi.fn().mockResolvedValue({ id: "user_1", emailVerifiedAt: null, isActive: true }) },
        auditLog: { count: vi.fn().mockResolvedValue(5), create: vi.fn() },
        emailVerificationToken: { findFirst: vi.fn(), updateMany: vi.fn() },
      };
      vi.mocked(getPrisma).mockReturnValue({ $transaction: vi.fn((callback) => callback(tx)) } as never);
      const data = new FormData();
      data.set("email", "newuser@test.com");
      data.set("code", "123456");
      await expect(verifyEmailAction(idleState, data)).resolves.toMatchObject({ status: "error" });
      expect(tx.emailVerificationToken.findFirst).not.toHaveBeenCalled();
      expect(session.createSession).not.toHaveBeenCalled();
    });

    it("consumes a valid verification token and activates the matching email", async () => {
      const tokenStore = {
        findUnique: vi.fn().mockResolvedValue({
          id: "verification_1",
          userId: "user_1",
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      };
      const tx = {
        emailVerificationToken: tokenStore,
        user: { update: vi.fn().mockResolvedValue({ id: "user_1" }) },
      };
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) => callback(tx)),
      } as never);

      const formData = new FormData();
      formData.set("token", "single-use-token");

      await expect(
        verifyEmailAction({ status: "idle" }, formData),
      ).rejects.toThrow("REDIRECT:/app");
      expect(session.createSession).toHaveBeenCalledWith("user_1");

      expect(tokenStore.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            emailVerifiedAt: expect.any(Date),
            verificationStatus: "VERIFIED",
          }),
          where: { id: "user_1" },
        }),
      );
    });

    it("does not create a session from a previously consumed verification link", async () => {
      const tx = {
        emailVerificationToken: {
          findUnique: vi.fn().mockResolvedValue({
            id: "verification_1",
            userId: "user_1",
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        user: {
          findUnique: vi.fn().mockResolvedValue({
            emailVerifiedAt: new Date(),
          }),
          update: vi.fn(),
        },
      };
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) => callback(tx)),
      } as never);

      const formData = new FormData();
      formData.set("token", "already-consumed-token");

      await expect(
        verifyEmailAction({ status: "idle" }, formData),
      ).rejects.toThrow("REDIRECT:/sign-in?verified=1");
      expect(session.createSession).not.toHaveBeenCalled();
    });

    it("rejects an unknown or already-consumed verification token", async () => {
      const tx = {
        emailVerificationToken: {
          findUnique: vi.fn().mockResolvedValue(null),
          updateMany: vi.fn(),
        },
        user: { update: vi.fn() },
      };
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) => callback(tx)),
      } as never);

      const formData = new FormData();
      formData.set("token", "not-a-real-token");

      await expect(
        verifyEmailAction({ status: "idle" }, formData),
      ).resolves.toMatchObject({
        message: "This verification link is invalid or has expired. Request a new one below.",
        status: "error",
      });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it("issues a fresh 30-minute code on resend without changing the request limit", async () => {
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
        user: { findUnique: vi.fn().mockResolvedValue({ id: "user_1", email: "newuser@test.com", emailVerifiedAt: null, isActive: true }) },
        emailVerificationToken: {
          count: vi.fn().mockResolvedValue(0),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          create: vi.fn().mockResolvedValue({ id: "new_code" }),
        },
      };
      vi.mocked(getPrisma).mockReturnValue({ $transaction: vi.fn((callback) => callback(tx)) } as never);
      const formData = new FormData();
      formData.set("email", "newuser@test.com");
      const issuedAfter = Date.now();
      await expect(resendEmailVerificationAction(idleState, formData)).resolves.toMatchObject({ status: "success" });
      const expiresAt = tx.emailVerificationToken.create.mock.calls[0][0].data.expiresAt as Date;
      expect(expiresAt.getTime()).toBeGreaterThanOrEqual(issuedAfter + 30 * 60_000);
      expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
      expect(tx.emailVerificationToken.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { userId: "user_1", consumedAt: null },
      }));
      tx.emailVerificationToken.count.mockResolvedValue(6);
      tx.emailVerificationToken.create.mockClear();
      await expect(resendEmailVerificationAction(idleState, formData)).resolves.toMatchObject({ status: "success" });
      expect(tx.emailVerificationToken.create).not.toHaveBeenCalled();
    });

    it("does not reveal whether an address exists when a link is resent", async () => {
      const tx = {
        user: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
      };
      vi.mocked(getPrisma).mockReturnValue({
        $transaction: vi.fn((callback) => callback(tx)),
      } as never);

      const formData = new FormData();
      formData.set("email", "unknown@test.com");

      await expect(
        resendEmailVerificationAction({ status: "idle" }, formData),
      ).resolves.toMatchObject({
        message: "If this account still needs verification, a new six-digit code will be sent.",
        status: "success",
      });
    });
  });

  describe("signOutAction", () => {
    it("destroys session and redirects to /", async () => {
      await expect(signOutAction()).rejects.toThrow("REDIRECT:/");
      expect(session.destroySession).toHaveBeenCalled();
    });
  });
});
