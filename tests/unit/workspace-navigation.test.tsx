import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { agreementNextStep, WorkNavigation } from "@/components/workspace/work-navigation";

describe("connected MVP workspace", () => {
  it("links every core work destination and identifies the current page", () => {
    const html = renderToStaticMarkup(<WorkNavigation current="received" />);
    for (const path of ["/app/discover", "/app/proposals/sent", "/app/proposals/received", "/app/deals", "/app/reviews"]) {
      expect(html).toContain(`href="${path}"`);
    }
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*href="\/app\/proposals\/received"|href="\/app\/proposals\/received"[^>]*aria-current="page"/);
  });

  it("shows the appropriate next step for the participant and agreement state", () => {
    expect(agreementNextStep("IN_PROGRESS", "provider")).toMatchObject({ label: "Submit delivery", route: "/deliveries" });
    expect(agreementNextStep("IN_PROGRESS", "buyer")).toMatchObject({ label: "View milestones", route: "/milestones" });
    expect(agreementNextStep("SUBMITTED", "buyer")).toMatchObject({ label: "Review delivery", route: "/deliveries" });
    expect(agreementNextStep("SUBMITTED", "provider")).toMatchObject({ label: "View delivery" });
    expect(agreementNextStep("DISPUTED", "buyer").detail).toContain("Service Center");
    expect(agreementNextStep("APPROVED", "provider").label).toBe("View agreement");
  });
});
