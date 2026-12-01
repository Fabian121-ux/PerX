import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { adminUserSearchScope } from "@/lib/data/admin-user-search";
import { encodeCursor, normalizeCursorPageParams } from "@/lib/data/cursor";

const mocks = vi.hoisted(() => ({ requireCapability: vi.fn(), usersPage: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireCapabilityOrNotFound: mocks.requireCapability }));
vi.mock("@/lib/data/admin", () => ({ getAdminUsersPage: mocks.usersPage }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
import AdminUsersPage from "@/app/admin/users/(list)/page";

describe("admin user directory search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCapability.mockResolvedValue({ id: "admin" });
    mocks.usersPage.mockResolvedValue({ items: [], cursor: "current", nextCursor: "next", pageSize: 20 });
  });
  it("requires user-reading permission, normalizes search and retains it during pagination", async () => {
    const html = renderToStaticMarkup(await AdminUsersPage({ searchParams: Promise.resolve({ q: "  @founder  ", cursor: "current" }) }));
    expect(mocks.requireCapability).toHaveBeenCalledWith("users:read");
    expect(mocks.usersPage).toHaveBeenCalledWith({ cursor: "current", pageSize: 20, query: "@founder" });
    expect(html).toContain("/admin/users?q=%40founder&amp;cursor=next");
    expect(html).toContain("No matching account");
  });
  it("does not represent database failure as an empty directory", async () => {
    mocks.usersPage.mockRejectedValue(new Error("offline"));
    const html = renderToStaticMarkup(await AdminUsersPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("User records are temporarily unavailable");
    expect(html).not.toContain("No matching account");
  });
  it("binds cursors to the search without storing the query directly", () => {
    const scope = adminUserSearchScope("founder@example.test");
    expect(scope).not.toContain("founder@example.test");
    const cursor = encodeCursor({ id: "u1", timestamp: new Date("2026-12-01"), scope });
    expect(normalizeCursorPageParams({ cursor }, scope).cursor?.id).toBe("u1");
    expect(() => normalizeCursorPageParams({ cursor }, adminUserSearchScope("different"))).toThrow("Invalid cursor scope");
  });
});
