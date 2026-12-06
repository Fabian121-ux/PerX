import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
const home = readFileSync(join(process.cwd(), "src/components/feed/home-feed-view.tsx"), "utf8");

function themeToken(name: string, mode: "light" | "dark") {
  const scope = mode === "dark" ? css.slice(css.indexOf(".dark {")) : css.slice(css.indexOf(":root {"));
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(scope);
  if (!match) throw new Error(`Missing ${name} in ${mode} theme`);
  return match[1];
}

function rgb(hex: string) {
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
}

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

function ratio(foreground: string, background: string) {
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe("site-wide readable text and button colour pairs", () => {
  it("keeps dark and light theme foreground/muted text readable on cards", () => {
    for (const mode of ["dark", "light"] as const) {
      const surface = themeToken("px-surface", mode);
      expect(ratio(themeToken("px-text", mode), surface)).toBeGreaterThanOrEqual(7);
      expect(ratio(themeToken("px-text-muted", mode), surface)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(themeToken("px-primary-ink", mode), surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the Home Explore all chip readable even in dark mode and on hover", () => {
    expect(home).toContain("ptahx-discovery-all");
    expect(css).toContain(".dark .ptahx-discovery-all");
    expect(css).toContain(".dark .ptahx-discovery-all:hover");
    expect(ratio("#141414", "#ffffff")).toBeGreaterThanOrEqual(7);
    expect(ratio("#141414", "#f9f0d2")).toBeGreaterThanOrEqual(7);
  });

  it("keeps gold controls, neutral surfaces and text readable in both modes", () => {
    for (const mode of ["light", "dark"] as const) {
      expect(ratio("#ffffff", themeToken("px-primary", mode))).toBeGreaterThanOrEqual(4.5);
      expect(ratio("#141414", themeToken("px-gold", "light"))).toBeGreaterThanOrEqual(7);
      expect(ratio(themeToken("px-primary-ink", mode), themeToken("px-surface-soft", mode))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(themeToken("px-text-muted", mode), themeToken("px-muted", mode))).toBeGreaterThanOrEqual(4.5);
    }
    expect(css).toContain("background: var(--px-gold);\n    color: #141414;");
    expect(themeToken("px-sidebar", "light")).toBe("#111111");
    expect(themeToken("px-surface", "light")).toBe("#ffffff");
    expect(themeToken("px-surface", "dark")).toBe("#191919");
  });

  it("keeps image-overlay badges independent of theme and uses the correct public header logo", () => {
    const badge = css.match(/\.ptahx-image-badge\s*\{([^}]+)\}/)?.[1] ?? "";
    expect(badge).toContain("background-color: #ffffff;");
    expect(badge).toContain("color: #141414;");
    expect(ratio("#141414", "#ffffff")).toBeGreaterThanOrEqual(7);
    const detail = readFileSync(join(process.cwd(), "src/app/(public)/opportunities/[slug]/page.tsx"), "utf8");
    const header = readFileSync(join(process.cwd(), "src/components/layout/site-header.tsx"), "utf8");
    expect(detail.match(/<Badge onImage/g)).toHaveLength(2);
    expect(header).toContain('className="h-11 dark:hidden"');
    expect(header).toContain('<BrandLogo dark className="hidden h-11 dark:block"');
    expect(ratio("#141414", "#d4af37")).toBeGreaterThanOrEqual(7);
  });

  it("keeps tracking summary text and shared metric accents in the current theme", () => {
    const metrics = readFileSync(join(process.cwd(), "src/components/app-section.tsx"), "utf8");
    expect(metrics).toContain("bg-[color:var(--px-primary-soft)]");
    expect(metrics).not.toMatch(/rgba\(15,76,129|rgba\(124,58,237|linear-gradient/);
    for (const mode of ["light", "dark"] as const) {
      const surface = themeToken("px-surface-soft", mode);
      expect(ratio(themeToken("px-text", mode), surface)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(themeToken("px-text-muted", mode), surface)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(themeToken("px-primary-ink", mode), surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("preserves green success status surfaces instead of recolouring to gold", () => {
    const aliases = css.slice(css.indexOf("  .bg-blue-50,"), css.indexOf("  .ring-blue-100,"));
    expect(aliases).not.toContain(".bg-emerald-50");
  });
});
