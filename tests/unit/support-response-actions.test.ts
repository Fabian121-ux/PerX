import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(),
  message: vi.fn(), update: vi.fn(), notification: vi.fn(), audit: vi.fn(), lock: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), unstable_rethrow: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/logging/audit", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({
  getPrisma: () => ({
    $transaction: (fn: (tx: unknown) => unknown) => fn({
      $queryRaw: mocks.lock,
      supportTicket: { findFirst: mocks.findFirst, findUnique: mocks.findUnique, update: mocks.update },
      ticketMessage: { create: mocks.message },
      notification: { create: mocks.notification },
      auditLog: { create: mocks.audit },
    }),
  }),
}));
import { replySupportTicketAction, updateSupportTicketStatusAction } from "@/features/support/actions";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
const idle = { status: "idle" as const };
describe("support response actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireUser.mockResolvedValue({ id: "member", roles: ["MEMBER"] });
    mocks.findFirst.mockResolvedValue({ authorId: "member", status: "OPEN" });
    mocks.findUnique.mockResolvedValue({ authorId: "member", status: "OPEN" });
  });
  it("restricts replies to the requester or authorized staff", async () => {
    mocks.findFirst.mockResolvedValue(null);
    expect((await replySupportTicketAction(idle, form({ ticketId: "other", message: "Hello" }))).status).toBe("error");
    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "other", authorId: "member" } }));
    expect(mocks.message).not.toHaveBeenCalled();
  });
  it("moves a requester reply back to OPEN", async () => {
    mocks.findFirst.mockResolvedValue({ authorId: "member", status: "WAITING_ON_USER" });
    expect((await replySupportTicketAction(idle, form({ ticketId: "ticket", message: "More information" }))).status).toBe("success");
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "ticket" }, data: { status: "OPEN" } });
    expect(mocks.notification).not.toHaveBeenCalled();
  });
  it("notifies the requester after a staff reply and updates the status", async () => {
    mocks.requireUser.mockResolvedValue({ id: "admin", roles: ["ADMIN"] });
    expect((await replySupportTicketAction(idle, form({ ticketId: "ticket", message: "Support response" }))).status).toBe("success");
    expect(mocks.message).toHaveBeenCalledWith({ data: { ticketId: "ticket", senderId: "admin", body: "Support response" } });
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "ticket" }, data: { status: "WAITING_ON_USER" } });
    expect(mocks.notification).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "member", type: "SUPPORT_REPLY", actionUrl: "/app/service-center/ticket" }) });
  });
  it("does not allow replies on resolved requests", async () => {
    mocks.findFirst.mockResolvedValue({ authorId: "member", status: "RESOLVED" });
    expect((await replySupportTicketAction(idle, form({ ticketId: "ticket", message: "Hello" }))).status).toBe("error");
    expect(mocks.message).not.toHaveBeenCalled();
  });
  it("restricts status changes to staff, and records successful changes", async () => {
    const data = form({ ticketId: "ticket", status: "RESOLVED" });
    expect((await updateSupportTicketStatusAction(idle, data)).status).toBe("error");
    expect(mocks.update).not.toHaveBeenCalled();
    mocks.requireUser.mockResolvedValue({ id: "admin", roles: ["ADMIN"] });
    expect((await updateSupportTicketStatusAction(idle, data)).status).toBe("success");
    expect(mocks.audit).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "support.status_changed", metadata: { previous: "OPEN", status: "RESOLVED" } }) });
    expect(mocks.notification).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "member", type: "SUPPORT" }) });
  });
});
