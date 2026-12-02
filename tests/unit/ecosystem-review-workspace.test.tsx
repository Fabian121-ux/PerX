// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  dealFindMany: vi.fn(),
  reviewFindMany: vi.fn(),
  mode: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/env", () => ({ getResolvedDataMode: mocks.mode }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: () => ({
  deal: { findMany: mocks.dealFindMany },
  review: { findMany: mocks.reviewFindMany },
}) }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
import ReviewsPage from "@/app/app/reviews/page";

describe("ecosystem reviews workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mode.mockReturnValue("database");
    mocks.requireUser.mockResolvedValue({ id: "viewer", roles: ["CLIENT"] });
    mocks.dealFindMany.mockResolvedValue([{
      id: "deal-1", proposal: { opportunity: { title: "Startup website" } },
      participants: [{ userId: "viewer", user: { name: "Viewer" } }, { userId: "other", user: { name: "Partner" } }],
      reviews: [],
    }]);
    mocks.reviewFindMany.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("links completed agreements to feedback and scopes all queries to the current user", async () => {
    render(await ReviewsPage({}));
    expect(screen.getByRole("link", { name: "Leave feedback" })).toHaveAttribute("href", "/app/deals/deal-1");
    expect(mocks.dealFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: { in: ["APPROVED", "RELEASED"] }, participants: { some: { userId: "viewer" } } },
      take: 21,
    }));
    expect(mocks.reviewFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ authorId: "viewer" }, { subjectId: "viewer", visibility: "PUBLIC" }] },
      take: 20,
    }));
  });
  it("allows ordinary members to leave feedback only for a completed agreement with an unreviewed participant", async () => {
    mocks.requireUser.mockResolvedValue({ id: "viewer", roles: ["MEMBER"] });
    render(await ReviewsPage({}));
    expect(screen.getByRole("link", { name: "Leave feedback" })).toHaveAttribute("href", "/app/deals/deal-1");
    cleanup();
    mocks.dealFindMany.mockResolvedValueOnce([{ id: "deal-1", proposal: { opportunity: { title: "Startup website" } }, participants: [{ userId: "viewer", user: { name: "Viewer" } }, { userId: "other", user: { name: "Partner" } }], reviews: [{ subjectId: "other" }] }]);
    render(await ReviewsPage({}));
    expect(screen.queryByRole("link", { name: "Leave feedback" })).toBeNull();
    expect(screen.getByRole("link", { name: "View agreement" })).toBeVisible();
  });
  it("does not invite users without review permission to submit", async () => {
    mocks.requireUser.mockResolvedValue({ id: "viewer", roles: ["INTERNAL_TESTER"] });
    render(await ReviewsPage({}));
    expect(screen.queryByRole("link", { name: "Leave feedback" })).toBeNull();
    expect(screen.getByRole("link", { name: "View agreement" })).toBeVisible();
  });
  it("shows an outage instead of a misleading empty list", async () => {
    mocks.dealFindMany.mockRejectedValue(new Error("offline"));
    render(await ReviewsPage({}));
    expect(screen.getByText(/Agreements are temporarily unavailable/)).toBeVisible();
    expect(screen.queryByText("No completed agreements on this page")).toBeNull();
  });
  it("does not query production data in mock mode", async () => {
    mocks.mode.mockReturnValue("mock");
    render(await ReviewsPage({}));
    expect(screen.getByText("Preview only")).toBeVisible();
    expect(mocks.dealFindMany).not.toHaveBeenCalled();
    expect(mocks.reviewFindMany).not.toHaveBeenCalled();
  });
});
