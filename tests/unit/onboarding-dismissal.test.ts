import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  updateMany: vi.fn(),
  audit: vi.fn(),
  log: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/db/prisma", () => ({
  getPrisma: () => ({ user: { updateMany: mocks.updateMany } }),
}));
vi.mock("@/lib/logging/audit", () => ({ writeAuditLog: mocks.audit }));
vi.mock("@/lib/logging/runtime", () => ({ logServerDataError: mocks.log }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { dismissOnboardingChecklistAction } from "@/features/onboarding/actions";

describe("onboarding dismissal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireUser.mockResolvedValue({ id: "member-1" });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.audit.mockResolvedValue(undefined);
  });

  it("records the first dismissal for the authenticated member only", async () => {
    await dismissOnboardingChecklistAction();
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "member-1", onboardingDismissedAt: null },
      data: { onboardingDismissedAt: expect.any(Date) },
    });
    expect(mocks.audit).toHaveBeenCalledWith({
      actorId: "member-1",
      action: "onboarding.dismissed",
      entityId: "member-1",
      entityType: "user",
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/app");
  });

  it("does not rewrite or audit a dismissal already claimed by another request", async () => {
    mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await Promise.all([dismissOnboardingChecklistAction(), dismissOnboardingChecklistAction()]);
    expect(mocks.audit).toHaveBeenCalledTimes(1);
    expect(mocks.revalidate).toHaveBeenCalledTimes(2);
  });

  it("does not touch the database without an authenticated member", async () => {
    mocks.requireUser.mockRejectedValueOnce(new Error("sign-in required"));
    await expect(dismissOnboardingChecklistAction()).rejects.toThrow("sign-in required");
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("revalidates after committed dismissal despite unexpected audit failure", async () => {
    mocks.audit.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(dismissOnboardingChecklistAction()).resolves.toBeUndefined();
    expect(mocks.log).toHaveBeenCalledWith(expect.objectContaining({
      operation: "onboarding.dismiss.audit",
      route: "/app",
    }));
    expect(mocks.revalidate).toHaveBeenCalledWith("/app");
  });

  it("reports failed persistence without claiming or auditing completion", async () => {
    mocks.updateMany.mockRejectedValueOnce(new Error("write unavailable"));
    await expect(dismissOnboardingChecklistAction()).rejects.toThrow("write unavailable");
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});
