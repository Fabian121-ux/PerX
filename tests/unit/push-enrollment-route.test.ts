import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: vi.fn(), token: vi.fn(), config: vi.fn(), register: vi.fn(), revoke: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: mocks.user, getCurrentSessionTokenHash: mocks.token }));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://ptahx.com" }) }));
vi.mock("@/lib/notifications/push-enrollment-config", () => ({ getPushEnrollmentConfig: mocks.config }));
vi.mock("@/lib/notifications/push-subscription-store", () => ({
  registerSessionPushSubscription: mocks.register, revokeSessionPushSubscription: mocks.revoke,
}));
import { GET, POST, DELETE } from "@/app/api/push-subscription/route";

const payload = { endpoint: "fixture", keys: {} };
function request(method: string, options: { viewer?: string; origin?: string; body?: string; type?: string } = {}) {
  return new Request("https://ptahx.com/api/push-subscription", {
    method, headers: {
      "x-ptahx-viewer": options.viewer ?? "user-a",
      origin: options.origin ?? "https://ptahx.com",
      "content-type": options.type ?? "application/json",
    },
    ...(method === "POST" ? { body: options.body ?? JSON.stringify(payload) } : {}),
  });
}

describe("push enrollment boundary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.user.mockResolvedValue({ id: "user-a" });
    mocks.token.mockResolvedValue("session-hash");
    mocks.config.mockReturnValue(null);
    mocks.register.mockResolvedValue({ status: "registered" });
    mocks.revoke.mockResolvedValue(undefined);
  });

  it("does not advertise or enroll before the sender is available", async () => {
    const result = await GET(request("GET"));
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(await result.json()).toEqual({ available: false });
    expect((await POST(request("POST"))).status).toBe(503);
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated and stale-account requests", async () => {
    mocks.user.mockResolvedValueOnce(null);
    expect((await GET(request("GET"))).status).toBe(401);
    expect((await GET(request("GET", { viewer: "other" }))).status).toBe(409);
    mocks.token.mockResolvedValueOnce(null);
    expect((await DELETE(request("DELETE"))).status).toBe(401);
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it("requires the configured origin on all mutations", async () => {
    mocks.config.mockReturnValue({ publicKey: "fixture-public-key" });
    expect((await POST(request("POST", { origin: "https://example.invalid" }))).status).toBe(403);
    expect((await DELETE(request("DELETE", { origin: "null" }))).status).toBe(403);
    expect(mocks.register).not.toHaveBeenCalled();
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it("bounds and validates the request body before passing it to the store", async () => {
    mocks.config.mockReturnValue({ publicKey: "fixture-public-key" });
    for (const input of [{ body: "x".repeat(4097) }, { body: "{" }, { type: "text/plain" }]) {
      expect((await POST(request("POST", input))).status).toBe(400);
    }
    expect(mocks.register).not.toHaveBeenCalled();
    expect(await (await POST(request("POST"))).json()).toEqual({ registered: true });
    expect(mocks.register).toHaveBeenCalledWith("user-a", "session-hash", payload);
  });

  it("maps registration conflicts without returning private database data", async () => {
    mocks.config.mockReturnValue({ publicKey: "fixture-public-key" });
    mocks.register.mockResolvedValue({ status: "conflict", private: "not returned" });
    const response = await POST(request("POST"));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "This browser subscription is already registered." });
  });

  it("allows session-bound revocation even with enrollment disabled", async () => {
    expect(await (await DELETE(request("DELETE"))).json()).toEqual({ revoked: true });
    expect(mocks.revoke).toHaveBeenCalledWith("user-a", "session-hash");
    mocks.revoke.mockRejectedValueOnce(new Error("private database failure"));
    expect((await DELETE(request("DELETE"))).status).toBe(503);
  });
});
