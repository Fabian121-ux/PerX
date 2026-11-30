import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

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

import { DiscoverExperience } from "@/components/discover/discover-experience";
import { calculateTrustSummary } from "@/lib/trust/engine";

describe("discovery profile navigation", () => {
  it("links profile identity and action without a duplicate people rail in the app", () => {
    const profile = {
      headline: "Building a startup",
      name: "Ada Lovelace",
      role: "Founder",
      trust: calculateTrustSummary({
        emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
        profileCompleteness: 85,
        verificationStatus: "VERIFIED",
      }),
      username: "ada-lovelace",
    };

    const markup = renderToStaticMarkup(
      <DiscoverExperience
        basePath="/app/discover"
        categories={[]}
        mode="app"
        opportunities={[]}
        params={{ type: "PEOPLE" }}
        profiles={[profile]}
      />,
    );

    expect(markup.match(/href="\/u\/ada-lovelace"/g)).toHaveLength(2);
    expect(markup).toContain('aria-label="View Ada Lovelace profile"');
    expect(markup).toContain("View profile");
    expect(markup).not.toContain("People to connect");
    expect(markup).not.toContain("Discovery guide");
  });
  it("exposes founder and startup discovery and preserves filters on real next-page links", () => {
    const html = renderToStaticMarkup(<DiscoverExperience basePath="/app/discover" mode="app" categories={[]} opportunities={[]} params={{ type: "STARTUP", q: "software", category: "technology" }} pagination={{ nextCursor: "next-id" }} />);
    expect(html).toContain("Founders");
    expect(html).toContain("Cofounders");
    expect(html).toContain("Next page");
    expect(html).toContain('href="/app/discover?type=STARTUP&amp;q=software&amp;category=technology&amp;cursor=next-id"');
    expect(html).not.toContain("Page 1 of 1");
  });

  it("keeps the selected filter in the compact search and offers a reset", () => {
    const html = renderToStaticMarkup(<DiscoverExperience basePath="/app/discover" mode="app" categories={[]} opportunities={[]} params={{ type: "STARTUP", q: "software" }} />);
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('name="type" value="STARTUP"');
    expect(html).toContain("Clear filters");
    expect(html).not.toContain("Grid view");
  });
  it("does not present an unavailable query as zero results", () => {
    const html = renderToStaticMarkup(<DiscoverExperience basePath="/app/discover" mode="app" categories={[]} opportunities={[]} dataUnavailable />);
    expect(html).toContain("Results unavailable");
    expect(html).not.toContain("0 results on this page");
  });

});
