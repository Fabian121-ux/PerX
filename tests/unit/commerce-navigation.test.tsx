// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommerceNavigation } from "@/components/deals/commerce-navigation";

vi.mock("next/link", () => ({
  default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a>,
}));

afterEach(cleanup);

describe("commercial workflow navigation", () => {
  it.each(["/app/proposals/sent", "/app/proposals/received", "/app/deals"] as const)("highlights only the active destination %s", (active) => {
    render(<CommerceNavigation active={active} />);
    const nav = screen.getByRole("navigation", { name: "Agreement workflow" });
    const links = within(nav).getAllByRole("link");
    expect(links).toHaveLength(3);
    const current = links.filter((link) => link.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", active);
    expect(within(nav).getByRole("link", { name: "My agreements" })).toHaveAttribute("href", "/app/deals");
  });
});
