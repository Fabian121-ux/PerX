// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  dismiss: vi.fn(),
  pathname: "/app",
  push: vi.fn(),
}));

vi.mock("@/features/onboarding/actions", () => ({
  dismissOnboardingChecklistAction: mocks.dismiss,
}));

vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({
      children,
      href,
      ...props
    }: {
      children: React.ReactNode;
      href: string;
      [key: string]: unknown;
    }) => React.createElement("a", { ...props, href }, children),
  };
});

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: mocks.push, replace: vi.fn(), refresh: vi.fn() }),
}));

import { WelcomeGuide } from "@/components/onboarding/welcome-guide";
import { SidebarNavigation } from "@/components/dashboard/dashboard-sidebar";

afterEach(() => {
  cleanup();
  mocks.pathname = "/app";
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("visual product tour", () => {
  const start = async () => {
    await act(async () => { window.dispatchEvent(new Event("ptahx-open-guide")); });
    await screen.findByRole("dialog");
  };

  it("keeps permanent sidebar access without rendering any floating launcher", async () => {
    render(<><SidebarNavigation /><WelcomeGuide showWelcome={false} /></>);
    expect(screen.queryByRole("button", { name: "Open the PtahX getting started guide" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Expand the getting started guide" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Getting started guide" }));
    expect(await screen.findByRole("dialog", { name: "Your Home feed" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close visual tour" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: "Expand the getting started guide" })).toBeNull();
    expect(mocks.dismiss).not.toHaveBeenCalled();
  });

  it("highlights an actual target and moves through steps without changing user data", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    render(<><main id="main-content"><button data-tour="home-feed">Home</button></main><WelcomeGuide showWelcome={false} /></>);
    const target = screen.getByRole("button", { name: "Home" });
    const rect = { x: 20, y: 30, left: 20, top: 30, right: 120, bottom: 70, width: 100, height: 40, toJSON: () => ({}) };
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(rect);
    vi.spyOn(target, "getClientRects").mockReturnValue(Object.assign([rect], { item: (i: number) => i === 0 ? rect : null }) as unknown as DOMRectList);
    await start();
    expect(await screen.findByTestId("product-tour-spotlight")).toHaveStyle({ left: "14px", top: "24px" });
    expect(screen.getByTestId("product-tour-pointer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("dialog", { name: "Explore shortcuts" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("dialog", { name: "Open Discover" })).toBeInTheDocument();
    expect(mocks.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open page" }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/app/discover", { scroll: false }));
    fireEvent.click(screen.getByRole("button", { name: "Skip tour" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not automatically interrupt an existing account even if onboarding was never dismissed", async () => {
    render(<WelcomeGuide showWelcome accountCreatedAtMs={Date.now() - 4 * 86_400_000} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await start();
    expect(screen.getByRole("dialog", { name: "Your Home feed" })).toBeInTheDocument();
  });

  it("offers an optional short welcome to new accounts", () => {
    mocks.dismiss.mockResolvedValue(undefined);
    render(<WelcomeGuide showWelcome accountCreatedAtMs={Date.now() - 60_000} />);
    expect(screen.getByRole("dialog", { name: "Welcome to PtahX" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Explore on my own" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("starts with route-specific guidance for Deal delivery pages", async () => {
    mocks.pathname = "/app/deals/deal_123/deliveries";
    render(<WelcomeGuide showWelcome={false} />);
    await start();
    expect(screen.getByRole("dialog", { name: "Deal deliveries" })).toBeInTheDocument();
    expect(screen.getByText(/Clients review the actual delivery/i)).toBeInTheDocument();
  });
});
