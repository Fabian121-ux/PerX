import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(), users: vi.fn(), approvals: vi.fn(), applications: vi.fn(),
  hasCapability: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ requireCapabilityOrNotFound: mocks.requireAdmin }));
vi.mock("@/lib/permissions/capabilities", () => ({ hasCapability: mocks.hasCapability }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: () => ({
  user: { count: mocks.users },
  auditLog: { count: mocks.approvals },
  traderApplication: { count: mocks.applications },
}) }));

import AdminActivityPage from "@/app/admin/activity/page";

describe("admin operational activity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAdmin.mockResolvedValue({ roles: ["ADMIN"] });
    mocks.hasCapability.mockReturnValue(true);
    mocks.users.mockResolvedValue(21);
    mocks.approvals.mockResolvedValue(12);
    mocks.applications.mockResolvedValue(3);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("reports real operational counts with the appropriate bounded query", async () => {
    const html = renderToStaticMarkup(await AdminActivityPage());
    expect(html).toContain("Automatic trader approvals");
    expect(html).toContain(">12<");
    expect(mocks.approvals).toHaveBeenCalledWith({ where: {
      entityType: "user", action: "system.trader_application.approved",
      createdAt: { gte: expect.any(Date) },
    } });
  });

  it("never queries metrics outside the administrator's capabilities", async () => {
    mocks.hasCapability.mockImplementation((_roles, capability) => capability === "users:read");
    const html = renderToStaticMarkup(await AdminActivityPage());
    expect(html).toContain("New accounts");
    expect(html).not.toContain("Automatic trader approvals");
    expect(mocks.approvals).not.toHaveBeenCalled();
    expect(mocks.applications).not.toHaveBeenCalled();
  });

  it("isolates a failed metric without misreporting it as zero", async () => {
    mocks.approvals.mockRejectedValue(new Error("Database unavailable"));
    const html = renderToStaticMarkup(await AdminActivityPage());
    expect(html).toContain("Unavailable");
    expect(html).toContain(">21<");
  });

  it("does not query anything when access is denied", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("Denied"));
    await expect(AdminActivityPage()).rejects.toThrow("Denied");
    expect(mocks.users).not.toHaveBeenCalled();
    expect(mocks.approvals).not.toHaveBeenCalled();
    expect(mocks.applications).not.toHaveBeenCalled();
  });
});
