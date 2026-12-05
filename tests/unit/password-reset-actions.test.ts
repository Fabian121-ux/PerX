import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  /**
   * EMAIL-1 moved provider delivery into `after()`, so the request path no
   * longer performs it. Tasks are captured rather than run: `after()` also
   * throws outside a request scope, which is why this mock is required at all.
   */
  afterTasks: [] as Array<() => unknown>,
  tokenFindFirst: vi.fn(),
  tokenFindUnique: vi.fn(),
  tokenUpdateMany: vi.fn(),
  deliver: vi.fn(),
  hasExceededResetRequestLimit: vi.fn(),
  hashPassword: vi.fn(),
  issuePasswordResetToken: vi.fn(),
  redirect: vi.fn((path: string) => {
    const error = new Error(`NEXT_REDIRECT:${path}`);
    (error as { digest?: string }).digest = `NEXT_REDIRECT;replace;${path}`;
    throw error;
  }),
  sessionDeleteMany: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  writeAuditLog: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/server", () => ({
  after: (task: () => unknown) => {
    mocks.afterTasks.push(task);
  },
}));
vi.mock("@/lib/logging/audit", () => ({ writeAuditLog: mocks.writeAuditLog }));
vi.mock("@/lib/logging/runtime", () => ({
  logServerDataError: vi.fn(),
  getRequestCorrelationId: () => "test",
}));
vi.mock("@/lib/auth/password", () => ({
  hashPassword: mocks.hashPassword,
  verifyPassword: vi.fn(),
}));
vi.mock("@/lib/auth/password-reset", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/password-reset")>()),
  hasExceededResetRequestLimit: mocks.hasExceededResetRequestLimit,
  issuePasswordResetToken: mocks.issuePasswordResetToken,
}));
vi.mock("@/lib/auth/password-reset-delivery", () => ({
  buildPasswordResetUrl: (token: string) => `https://app.test/r?token=${token}`,
  passwordResetDelivery: { deliverPasswordResetLink: mocks.deliver },
}));
vi.mock("@/lib/db/prisma", () => ({
  getPrisma: () => ({
    $transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        passwordResetToken: {
          findUnique: mocks.tokenFindUnique,
          updateMany: mocks.tokenUpdateMany,
        },
        session: { deleteMany: mocks.sessionDeleteMany },
        user: { update: mocks.userUpdate },
      }),
    passwordResetToken: { findFirst: mocks.tokenFindFirst },
    user: { findUnique: mocks.userFindUnique },
  }),
}));
vi.mock("@/lib/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/env")>()),
  hasDatabaseUrl: () => true,
  getResolvedDataMode: () => "database",
}));

import { logServerDataError } from "@/lib/logging/runtime";
import {
  passwordRecoveryAction,
  resetPasswordAction,
} from "@/features/auth/actions";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.append(key, value);
  return data;
}

async function captureRedirect(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    return String((error as Error).message);
  }
  return null;
}

/** Run the work `after()` deferred, as the runtime does post-response. */
async function flushAfterTasks() {
  const tasks = [...mocks.afterTasks];
  mocks.afterTasks.length = 0;
  for (const task of tasks) await task();
}

describe("password recovery request", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.afterTasks.length = 0;
    mocks.hasExceededResetRequestLimit.mockResolvedValue(false);
    mocks.issuePasswordResetToken.mockResolvedValue({
      expiresAt: new Date("2026-01-01T00:30:00.000Z"),
      token: "raw-token",
    });
  });

  it("issues a reset link for an existing active account", async () => {
    mocks.userFindUnique.mockResolvedValue({
      email: "user@ptahx.test",
      id: "user-1",
      isActive: true,
    });

    const redirected = await captureRedirect(() =>
      passwordRecoveryAction(form({ email: "user@ptahx.test" })),
    );

    expect(mocks.issuePasswordResetToken).toHaveBeenCalledWith({
      userId: "user-1",
    });
    expect(redirected).toContain("/password-recovery?status=requested");

    /*
     * Delivery must NOT have happened yet: the provider network call sits
     * behind `after()` so its latency cannot be part of the response, which
     * would make the known-account branch measurably slower.
     */
    expect(mocks.deliver).not.toHaveBeenCalled();
    await flushAfterTasks();
    expect(mocks.deliver).toHaveBeenCalledTimes(1);
  });

  it("returns the identical neutral response for an unknown email", async () => {
    mocks.userFindUnique.mockResolvedValue(null);

    const redirected = await captureRedirect(() =>
      passwordRecoveryAction(form({ email: "nobody@ptahx.test" })),
    );

    // Same destination as the existing-account case: no enumeration signal.
    expect(redirected).toContain("/password-recovery?status=requested");
    expect(mocks.issuePasswordResetToken).not.toHaveBeenCalled();
    await flushAfterTasks();
    expect(mocks.deliver).not.toHaveBeenCalled();
  });

  it("does not issue a link for a deactivated account", async () => {
    mocks.userFindUnique.mockResolvedValue({
      email: "user@ptahx.test",
      id: "user-1",
      isActive: false,
    });

    const redirected = await captureRedirect(() =>
      passwordRecoveryAction(form({ email: "user@ptahx.test" })),
    );

    expect(redirected).toContain("/password-recovery?status=requested");
    expect(mocks.issuePasswordResetToken).not.toHaveBeenCalled();
    // Flushed, so this cannot pass merely because nothing has run yet.
    await flushAfterTasks();
    expect(mocks.deliver).not.toHaveBeenCalled();
  });

  it("stays neutral for a malformed email", async () => {
    const redirected = await captureRedirect(() =>
      passwordRecoveryAction(form({ email: "not-an-email" })),
    );

    expect(redirected).toContain("/password-recovery?status=requested");
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
  });

  it("suppresses issuing when the request limit is exceeded", async () => {
    mocks.userFindUnique.mockResolvedValue({
      email: "user@ptahx.test",
      id: "user-1",
      isActive: true,
    });
    mocks.hasExceededResetRequestLimit.mockResolvedValue(true);

    const redirected = await captureRedirect(() =>
      passwordRecoveryAction(form({ email: "user@ptahx.test" })),
    );

    expect(redirected).toContain("/password-recovery?status=requested");
    expect(mocks.issuePasswordResetToken).not.toHaveBeenCalled();
  });
});

describe("reset password submission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hashPassword.mockResolvedValue("new-bcrypt-hash");
    mocks.tokenFindFirst.mockResolvedValue({ id: "token-1" });
    mocks.tokenFindUnique.mockResolvedValue({ id: "token-1", userId: "user-1" });
    mocks.tokenUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("rejects a token that is invalid, expired, or already used", async () => {
    mocks.tokenFindFirst.mockResolvedValue(null);

    const state = await resetPasswordAction(
      { status: "idle" },
      form({
        confirmPassword: "CorrectHorse9",
        password: "CorrectHorse9",
        token: "stale",
      }),
    );

    expect(state.status).toBe("error");
    expect(state.message).toMatch(/invalid or has expired/i);
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.hashPassword).not.toHaveBeenCalled();
    expect(mocks.tokenUpdateMany).not.toHaveBeenCalled();
  });

  it("rejects mismatched confirmation before consuming the token", async () => {
    const state = await resetPasswordAction(
      { status: "idle" },
      form({
        confirmPassword: "Different9999",
        password: "CorrectHorse9",
        token: "raw",
      }),
    );

    expect(state.status).toBe("error");
    expect(mocks.tokenUpdateMany).not.toHaveBeenCalled();
    expect(mocks.tokenFindFirst).not.toHaveBeenCalled();
  });

  it("enforces the shared password policy", async () => {
    const state = await resetPasswordAction(
      { status: "idle" },
      form({ confirmPassword: "short", password: "short", token: "raw" }),
    );

    expect(state.status).toBe("error");
    expect(state.message).toMatch(/at least 10 characters/i);
    expect(mocks.tokenUpdateMany).not.toHaveBeenCalled();
    expect(mocks.tokenFindFirst).not.toHaveBeenCalled();
  });

  it("writes a new hash and destroys every existing session", async () => {
    const redirected = await captureRedirect(() =>
      resetPasswordAction(
        { status: "idle" },
        form({
          confirmPassword: "CorrectHorse9",
          password: "CorrectHorse9",
          token: "raw",
        }),
      ),
    );

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      data: { passwordHash: "new-bcrypt-hash" },
      where: { id: "user-1" },
    });
    // Recovery must evict a stolen session cookie.
    expect(mocks.sessionDeleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
    });
    expect(redirected).toContain("/sign-in?passwordReset=1");
  });

  it("redirects after a committed password change even if the audit helper throws", async () => {
    mocks.writeAuditLog.mockRejectedValueOnce(new Error("audit unavailable"));
    const redirected = await captureRedirect(() =>
      resetPasswordAction({ status: "idle" }, form({
        confirmPassword: "CorrectHorse9",
        password: "CorrectHorse9",
        token: "raw",
      })),
    );
    expect(redirected).toContain("/sign-in?passwordReset=1");
    expect(mocks.tokenUpdateMany).toHaveBeenCalledTimes(1);
    expect(mocks.userUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.sessionDeleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(mocks.writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "auth.password_reset_completed" }));
    expect(logServerDataError).toHaveBeenCalledWith(expect.objectContaining({
      operation: "auth.password_reset.audit",
      route: "/reset-password",
    }));
  });

  it("never records the raw password or token in the audit trail", async () => {
    await captureRedirect(() =>
      resetPasswordAction(
        { status: "idle" },
        form({
          confirmPassword: "CorrectHorse9",
          password: "CorrectHorse9",
          token: "raw",
        }),
      ),
    );

    expect(mocks.writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: "auth.password_reset_completed", actorId: "user-1",
    }));
    const logged = JSON.stringify(mocks.writeAuditLog.mock.calls);
    expect(logged).not.toContain("CorrectHorse9");
    expect(logged).not.toContain("new-bcrypt-hash");
    expect(logged).not.toContain("raw");
  });
});
