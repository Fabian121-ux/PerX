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
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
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

  it("keeps one pointer and clicks a real navigation link instead of pushing a route", async () => {
    const click = vi.fn((event: React.MouseEvent) => event.preventDefault());
    render(<><main id="main-content"><button data-tour="home-feed">Home</button><div aria-label="Explore PtahX">Explore</div><a href="/app/discover" onClick={click}>Discover</a></main><WelcomeGuide showWelcome={false} /></>);
    const rect = { x: 20, y: 30, left: 20, top: 30, right: 120, bottom: 70, width: 100, height: 40, toJSON: () => ({}) };
    for (const target of [screen.getByRole("button", { name: "Home" }), screen.getByLabelText("Explore PtahX"), screen.getByRole("link", { name: "Discover" })]) {
      vi.spyOn(target, "getBoundingClientRect").mockReturnValue(rect);
      vi.spyOn(target, "getClientRects").mockReturnValue(Object.assign([rect], { item: (i: number) => i === 0 ? rect : null }) as unknown as DOMRectList);
    }
    await start();
    expect(await screen.findByTestId("product-tour-spotlight")).toHaveStyle({ left: "14px", top: "24px" });
    const pointer = screen.getByTestId("product-tour-pointer");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("dialog", { name: "Explore shortcuts" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByTestId("product-tour-pointer")).toBe(pointer);
    fireEvent.click(screen.getByRole("button", { name: "Skip tour" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the invitation for any account that has not dismissed onboarding, including a delayed first login", () => {
    render(<WelcomeGuide showWelcome />);
    expect(screen.getByRole("dialog", { name: "Welcome to PtahX" })).toBeVisible();
    expect(mocks.dismiss).not.toHaveBeenCalled();
  });

  it("offers an optional short welcome to new accounts", () => {
    mocks.dismiss.mockResolvedValue(undefined);
    render(<WelcomeGuide showWelcome />);
    expect(screen.getByRole("dialog", { name: "Welcome to PtahX" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Explore on my own" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("restores the welcome invitation and retries when saving the preference fails", async () => {
    mocks.dismiss.mockRejectedValueOnce(new Error("write unavailable")).mockResolvedValueOnce(undefined);
    render(<WelcomeGuide showWelcome />);
    fireEvent.click(screen.getByRole("button", { name: "Explore on my own" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not save your welcome preference.");
    expect(screen.getByRole("dialog", { name: "Welcome to PtahX" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Explore on my own" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.dismiss).toHaveBeenCalledTimes(2);
  });

  it("keeps the active tour open after a failed preference save and offers retry on exit", async () => {
    mocks.dismiss.mockRejectedValueOnce(new Error("write unavailable"));
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    render(<WelcomeGuide showWelcome />);
    fireEvent.click(screen.getByRole("button", { name: "Start visual tour" }));
    expect(await screen.findByRole("dialog", { name: "Your Home feed" })).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "Welcome to PtahX" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close visual tour" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not save your welcome preference.");
    expect(screen.getByRole("dialog", { name: "Welcome to PtahX" })).toBeVisible();
  });

  it("does not automatically show the invitation after the saved dismissal", () => {
    render(<WelcomeGuide showWelcome={false} />);
    expect(screen.queryByRole("dialog", { name: "Welcome to PtahX" })).toBeNull();
    expect(mocks.dismiss).not.toHaveBeenCalled();
  });

  it("starts with route-specific guidance for Deal delivery pages", async () => {
    mocks.pathname = "/app/deals/deal_123/deliveries";
    render(<WelcomeGuide showWelcome={false} />);
    await start();
    expect(screen.getByRole("dialog", { name: "Deal deliveries" })).toBeInTheDocument();
    expect(screen.getByText(/Clients review the actual delivery/i)).toBeInTheDocument();
  });
});
