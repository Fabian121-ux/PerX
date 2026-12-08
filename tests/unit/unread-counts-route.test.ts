import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: vi.fn(), snapshot: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/data/unread-counts", () => ({ getUnreadCountSnapshot: mocks.snapshot }));
import { GET } from "@/app/api/unread-counts/route";
const request = (viewer = "viewer") => new Request("https://ptahx.test/api/unread-counts", { headers: { "x-ptahx-viewer": viewer } });
describe("unread polling failure contract", () => {
  beforeEach(() => { vi.resetAllMocks(); mocks.user.mockResolvedValue({ id: "viewer" }); });
  it("returns 503 rather than false zero counts", async () => {
    mocks.snapshot.mockResolvedValue(null);
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("30");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Unread counts temporarily unavailable." });
  });
  it("distinguishes a genuine zero snapshot", async () => {
    const zero = { generalActivity: 0, pendingConnectionRequests: 0, unreadConversations: 0, unreadNews: 0 };
    mocks.snapshot.mockResolvedValue(zero);
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("x-ptahx-viewer")).toBe("viewer");
    expect(await response.json()).toEqual(zero);
  });
  it("rejects mismatched or absent sessions before reading counts", async () => {
    expect((await GET(request("other"))).status).toBe(409);
    mocks.user.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(401);
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });
});
