import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ findMany: vi.fn(), mode: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: () => ({ deal: { findMany: mocks.findMany } }) }));
vi.mock("@/lib/env", () => ({ getResolvedDataMode: mocks.mode }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
import { getAgreementRecords } from "@/lib/data/agreement-records";

describe("agreement history queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mode.mockReturnValue("database");
    mocks.findMany.mockResolvedValue([]);
  });
  it("includes approved agreements without treating them as paid and bounds the page", async () => {
    await getAgreementRecords("viewer", "completed");
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { participants: { some: { userId: "viewer" } }, status: { in: ["APPROVED", "RELEASED"] } },
      take: 21,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    }));
  });
  it("uses participant-scoped pagination and rejects a cursor from a different account", async () => {
    mocks.findMany.mockResolvedValue(Array.from({ length: 21 }, (_, i) => ({ id: "deal-" + i, updatedAt: new Date("2026-11-20") })));
    const first = await getAgreementRecords("viewer", "all");
    expect(first.items).toHaveLength(20);
    expect(first.nextCursor).toBeTruthy();
    const second = await getAgreementRecords("other", "all", first.nextCursor!);
    expect(second.unavailable).toBe(true);
    expect(mocks.findMany).toHaveBeenCalledTimes(1);
  });
  it("does not invent records during an outage or mock mode", async () => {
    mocks.findMany.mockRejectedValueOnce(new Error("offline"));
    expect(await getAgreementRecords("viewer", "all")).toMatchObject({ items: [], unavailable: true });
    mocks.mode.mockReturnValue("mock");
    expect(await getAgreementRecords("viewer", "completed")).toMatchObject({ items: [], preview: true });
    expect(mocks.findMany).toHaveBeenCalledTimes(1);
  });
});
