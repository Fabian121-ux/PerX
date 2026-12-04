// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getDealForUser: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  notFound: vi.fn(() => { throw new Error("notFound"); }),
}));

vi.mock("@/lib/auth/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/data/app", () => ({ getDealForUser: mocks.getDealForUser }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: mocks.notFound }));

import MilestonesPage from "@/app/app/deals/[dealId]/milestones/page";

describe("Deal milestone session and participant scope", () => {
  const page = () => MilestonesPage({ params: Promise.resolve({ dealId: "deal-1" }) });

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.redirect.mockImplementation((path: string) => { throw new Error(`redirect:${path}`); });
    mocks.notFound.mockImplementation(() => { throw new Error("notFound"); });
  });

  it("redirects a signed-out viewer before fetching any agreement", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await expect(page()).rejects.toThrow("redirect:/sign-in");
    expect(mocks.getDealForUser).not.toHaveBeenCalled();
  });

  it("returns not found when the participant-scoped lookup denies access", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "outsider" });
    mocks.getDealForUser.mockResolvedValue(null);
    await expect(page()).rejects.toThrow("notFound");
    expect(mocks.getDealForUser).toHaveBeenCalledWith("deal-1", "outsider");
  });

  it("renders authorized milestone records", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "participant" });
    mocks.getDealForUser.mockResolvedValue({
      milestones: [{ id: "m1", title: "Ship agreed work", description: "Delivery details", status: "APPROVED", amountMinor: BigInt(150000), currency: "NGN" }],
    });
    const view = render(await page());
    expect(mocks.getDealForUser).toHaveBeenCalledWith("deal-1", "participant");
    expect(view.getByRole("heading", { name: "Ship agreed work" })).toBeInTheDocument();
  });
});
