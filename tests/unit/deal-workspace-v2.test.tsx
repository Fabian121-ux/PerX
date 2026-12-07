// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getDealForUser: vi.fn(),
  getConversationForUser: vi.fn(),
  getPaymentReadiness: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  notFound: vi.fn(() => { throw new Error("notFound"); }),
}));

vi.mock("@/lib/auth/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/data/app", () => ({
  getDealForUser: mocks.getDealForUser,
  getConversationForUser: mocks.getConversationForUser,
}));
vi.mock("@/lib/payments/service", () => ({ getPaymentReadiness: mocks.getPaymentReadiness }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: mocks.notFound, unstable_rethrow: vi.fn() }));
vi.mock("@/features/deals/actions", () => ({ createReviewAction: vi.fn(), submitDeliveryAction: vi.fn(), approveDeliveryAction: vi.fn() }));

import DealWorkspacePage from "@/app/app/deals/[dealId]/page";
import DeliveriesPage from "@/app/app/deals/[dealId]/deliveries/page";

const deal = {
  id: "deal-real-1",
  status: "IN_PROGRESS",
  settlementMode: "PROVIDER_DISABLED",
  valueMinor: BigInt(3_500_000),
  currency: "NGN",
  proposal: {
    conversationId: "chat-abc",
    opportunity: { title: "Delivery service", type: "SERVICE" },
  },
  proposalVersion: {
    versionNumber: 2,
    deliveryDays: 14,
    includedRevisions: 1,
    description: "Deliver the accepted order in two weeks",
  },
  participants: [
    { id: "p1", userId: "user-buyer", role: "buyer", user: { name: "Buyer", username: "buyer" } },
    { id: "p2", userId: "user-provider", role: "provider", user: { name: "Provider", username: "provider" } },
  ],
  milestones: [
    { id: "m1", title: "Send design", description: "First delivery", amountMinor: BigInt(1_500_000), currency: "NGN", status: "APPROVED" },
    { id: "m2", title: "Ship goods", description: "Next delivery", amountMinor: BigInt(2_000_000), currency: "NGN", status: "IN_PROGRESS" },
  ],
  statusHistory: [
    { id: "history-1", toStatus: "IN_PROGRESS", reason: "Agreement accepted", createdAt: new Date("2026-10-19T12:00:00.000Z") },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-provider" });
  mocks.getDealForUser.mockResolvedValue(deal);
  mocks.getConversationForUser.mockResolvedValue({ id: "chat-abc" });
  mocks.getPaymentReadiness.mockReturnValue({ available: false, message: "Online payments are not active." });
});

describe("participant-authorized Deal room", () => {
  const page = () => DealWorkspacePage({ params: Promise.resolve({ dealId: "deal-real-1" }) });

  it("shows actual milestone progress, immutable terms and safe discussion route", async () => {
    const view = render(await page());
    expect(mocks.getDealForUser).toHaveBeenCalledWith("deal-real-1", "user-provider");
    expect(mocks.getConversationForUser).toHaveBeenCalledWith("chat-abc", "user-provider");
    expect(view.getByRole("heading", { name: "Work progress" })).toBeInTheDocument();
    expect(view.getByRole("progressbar", { name: "Approved milestone progress" })).toHaveAttribute("aria-valuenow", "50");
    expect(view.getByText(/Terms v2 locked/i)).toBeInTheDocument();
    expect(view.getByText(/This is the accepted version/i)).toBeInTheDocument();
    expect(view.getByText("Deliver the accepted order in two weeks")).toBeInTheDocument();
    expect(view.getByRole("link", { name: /Open conversation/i })).toHaveAttribute("href", "/app/messages/chat-abc");
    expect(view.getByRole("link", { name: /Submit delivery/i })).toHaveAttribute("href", "/app/deals/deal-real-1/deliveries");
    expect(view.getByText(/not a wallet/i)).toBeInTheDocument();
  });

  it("exposes product delivery coordination and tracking for both participants", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-provider", roles: ["FREELANCER"] });
    mocks.getDealForUser.mockResolvedValue({ ...deal, proposal: { ...deal.proposal, opportunity: { title: "Product agreement", type: "PRODUCT" } } });
    const room = render(await page());
    expect(room.getByRole("link", { name: "Manage delivery" })).toHaveAttribute("href", "/app/deals/deal-real-1/deliveries");
    expect(room.getByRole("link", { name: "Track this product" })).toHaveAttribute("href", "/app/track?deal=deal-real-1");
    room.unmount();
    const delivery = render(await DeliveriesPage({ params: Promise.resolve({ dealId: deal.id }) }));
    expect(delivery.getByRole("heading", { name: "Manage product delivery" })).toBeInTheDocument();
    expect(delivery.getByRole("link", { name: "Find logistics partners" })).toHaveAttribute("href", "/app/logistics");
    expect(delivery.getByRole("link", { name: "Track this product" })).toHaveAttribute("href", "/app/track?deal=deal-real-1");
    expect(delivery.getByText(/seller-reported, not carrier-verified/i)).toBeInTheDocument();
    expect(delivery.getByRole("button", { name: "Submit fulfillment for review" })).toBeInTheDocument();
    delivery.unmount();
    mocks.getCurrentUser.mockResolvedValue({ id: "user-buyer", roles: ["CLIENT"] });
    const buyer = render(await DeliveriesPage({ params: Promise.resolve({ dealId: deal.id }) }));
    expect(buyer.getByRole("link", { name: "Track this product" })).toBeInTheDocument();
    expect(buyer.queryByRole("button", { name: "Submit fulfillment for review" })).not.toBeInTheDocument();
  });

  it("does not link an inaccessible or removed chat", async () => {
    mocks.getConversationForUser.mockResolvedValue(null);
    const view = render(await page());
    expect(view.getByText(/No accessible linked conversation/i)).toBeInTheDocument();
    expect(view.queryByRole("link", { name: /Open conversation/i })).not.toBeInTheDocument();
  });

  it("keeps locked agreement terms accessible during a linked chat outage", async () => {
    mocks.getConversationForUser.mockRejectedValueOnce(new Error("Database unavailable"));
    const view = render(await page());
    expect(view.getByText(/Discussion is temporarily unavailable/i)).toBeInTheDocument();
    expect(view.getByText(/Terms v2 locked/i)).toBeInTheDocument();
    expect(view.queryByRole("link", { name: /Open conversation/i })).not.toBeInTheDocument();
  });

  it("allows feedback on approved non-custodial deals and hides already-reviewed targets", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-buyer", roles: ["CLIENT"] });
    const completed = { ...deal, status: "APPROVED", milestones: deal.milestones.map((item) => ({ ...item, status: "APPROVED" })) };
    mocks.getDealForUser.mockResolvedValue(completed);
    const view = render(await page());
    expect(view.getByRole("button", { name: "Submit review" })).toBeInTheDocument();
    expect(view.getByRole("option", { name: "Provider" })).toBeInTheDocument();
    view.unmount();
    mocks.getDealForUser.mockResolvedValue({ ...completed, reviews: [{ authorId: "user-buyer", subjectId: "user-provider" }] });
    const second = render(await page());
    expect(second.queryByRole("button", { name: "Submit review" })).not.toBeInTheDocument();
  });

  it("distinguishes recorded approval and simulated release from real payment", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-buyer", roles: ["CLIENT"] });
    const completed = { ...deal, status: "RELEASED", milestones: deal.milestones.map((item) => ({ ...item, status: "RELEASED" })) };
    mocks.getDealForUser.mockResolvedValue(completed);
    const view = render(await page());
    expect(view.getByRole("heading", { name: "Work approval recorded" })).toBeInTheDocument();
    expect(view.getByText("Simulated release recorded")).toBeInTheDocument();
    expect(view.getByText(/does not confirm any payment or transfer of funds/i)).toBeInTheDocument();
    expect(view.queryByRole("link", { name: "Review delivery" })).not.toBeInTheDocument();
    expect(view.getByRole("link", { name: "Discussion" })).toHaveClass("bg-[color:var(--px-primary)]");
  });

  it("shows the actual submitted work before the client can approve it", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-buyer", roles: ["CLIENT"] });
    mocks.getDealForUser.mockResolvedValue({
      ...deal, status: "SUBMITTED",
      milestones: [{ ...deal.milestones[1], status: "SUBMITTED" }],
      deliveries: [{ id: "delivery-1", milestoneId: "m2", title: "Completed shipment", notes: "Shipment record is ready for review.", status: "SUBMITTED", createdAt: new Date() }],
    });
    const view = render(await DeliveriesPage({ params: Promise.resolve({ dealId: deal.id }) }));
    expect(view.getAllByText("Shipment record is ready for review.").length).toBeGreaterThan(0);
    expect(view.getByRole("button", { name: "Approve submitted milestone" })).toBeInTheDocument();
    view.unmount();
    mocks.getDealForUser.mockResolvedValue({ ...deal, status: "SUBMITTED", milestones: [{ ...deal.milestones[1], status: "SUBMITTED" }], deliveries: [] });
    const second = render(await DeliveriesPage({ params: Promise.resolve({ dealId: deal.id }) }));
    expect(second.queryByRole("button", { name: "Approve submitted milestone" })).not.toBeInTheDocument();
    expect(second.getByText(/Approval is unavailable/i)).toBeInTheDocument();
  });

  it("keeps submitted work visible but hides approval when the server would deny it", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-buyer", roles: ["CLIENT"] });
    const submitted = {
      ...deal, status: "SUBMITTED",
      milestones: [{ ...deal.milestones[1], status: "SUBMITTED" }],
      deliveries: [{ id: "delivery-1", milestoneId: "m2", title: "Completed shipment", notes: "Ready for review.", status: "SUBMITTED", createdAt: new Date() }],
    };
    mocks.getDealForUser.mockResolvedValue({ ...submitted, releases: [{ id: "release-1", milestoneId: "m2" }] });
    const released = render(await DeliveriesPage({ params: Promise.resolve({ dealId: deal.id }) }));
    expect(released.queryByRole("button", { name: "Approve submitted milestone" })).not.toBeInTheDocument();
    expect(released.getByText(/Approval is unavailable for your account or this milestone/i)).toBeInTheDocument();
    expect(released.getAllByText("Ready for review.").length).toBeGreaterThan(0);
    released.unmount();

    mocks.getDealForUser.mockResolvedValue({
      ...submitted,
      participants: [{ id: "p0", userId: "other-buyer", role: "buyer", user: { name: "Other buyer", username: "other" } }, ...deal.participants],
    });
    const second = render(await DeliveriesPage({ params: Promise.resolve({ dealId: deal.id }) }));
    expect(second.queryByRole("button", { name: "Approve submitted milestone" })).not.toBeInTheDocument();
  });

  it("does not fetch related conversation for a Deal that the viewer cannot access", async () => {
    mocks.getDealForUser.mockResolvedValue(null);
    await expect(page()).rejects.toThrow("notFound");
    expect(mocks.getConversationForUser).not.toHaveBeenCalled();
  });

  it("does not access Deal records for a signed-out user", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(page()).rejects.toThrow("redirect:/sign-in");
    expect(mocks.getDealForUser).not.toHaveBeenCalled();
  });

  it("shows review action only to a buyer with a submitted milestone", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-buyer" });
    mocks.getDealForUser.mockResolvedValue({
      ...deal, status: "SUBMITTED",
      milestones: [{ ...deal.milestones[1], status: "SUBMITTED" }],
    });
    const view = render(await page());
    expect(view.getByRole("link", { name: "Review delivery" })).toHaveAttribute("href", "/app/deals/deal-real-1/deliveries");
    expect(view.queryByRole("link", { name: /Submit delivery/i })).not.toBeInTheDocument();
  });
});
