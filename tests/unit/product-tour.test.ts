import { describe, expect, it } from "vitest";
import { buildProductTour, clampSpotlight } from "@/lib/onboarding/product-tour";
import { filterAdminNavigation } from "@/components/admin/admin-navigation";

describe("product tour geometry and workspace navigation", () => {
  it("starts on the current page and has unique steps", () => {
    const steps = buildProductTour("/app/settings");
    expect(steps[0].id).toBe("settings");
    expect(steps[1].id).toBe("security");
    expect(new Set(steps.map((step) => step.id)).size).toBe(steps.length);
  });
  it("highlights conversation tools, not private message history", () => {
    expect(buildProductTour("/app/messages/chat-1").slice(0, 2).map((step) => step.id)).toEqual(["composer", "make-deal"]);
  });
  it("walks through search, filters and new chat before leaving Messages", () => {
    const steps = buildProductTour("/app/messages");
    expect(steps.slice(0, 3).map((step) => step.id)).toEqual(["messages", "message-filters", "new-chat"]);
    expect(steps.slice(0, 3).every((step) => step.route === "/app/messages")).toBe(true);
  });
  it("clips spotlight edges and rejects invisible nodes", () => {
    expect(clampSpotlight({ left: -5, top: 10, right: 100, bottom: 50 }, 320, 740)).toEqual({ x: 0, y: 4, width: 106, height: 52 });
    expect(clampSpotlight({ left: 400, top: 10, right: 500, bottom: 50 }, 320, 740)).toBeNull();
    expect(clampSpotlight({ left: 20, top: 20, right: 20, bottom: 50 }, 320, 740)).toBeNull();
  });
  it("filters only authorized admin groups supplied by the server", () => {
    const groups = [{ title: "People & access", links: [{ href: "/admin/users", label: "Users" }] }, { title: "System & security", links: [{ href: "/admin/audit", label: "Audit trail" }] }];
    expect(filterAdminNavigation(groups, "AUDIT")).toEqual([groups[1]]);
    expect(filterAdminNavigation(groups, "access")).toEqual([groups[0]]);
    expect(filterAdminNavigation(groups, "payments")).toEqual([]);
  });
});
