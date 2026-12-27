import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ config: vi.fn(), run: vi.fn() }));
vi.mock("@/lib/notifications/push-enrollment-config", () => ({ getPushDispatchConfig: mocks.config }));
vi.mock("@/lib/notifications/push-dispatch", () => ({ runPushDispatchBatch: mocks.run }));
import { GET } from "@/app/api/internal/push-dispatch/route";

const secret = "fixture-secret-with-at-least-32-characters";
const config = { publicKey: "fixture", privateKey: "private-fixture", subject: "mailto:push@example.invalid" };
function request(auth?: string) {
  return new Request("https://ptahx.com/api/internal/push-dispatch", {
    headers: auth ? { authorization: auth } : {},
  });
}
describe("authenticated push dispatch entrypoint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CRON_SECRET", secret);
    mocks.config.mockReturnValue(null);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("fails closed without a strong configured secret or matching bearer", async () => {
    for (const auth of [undefined, "Bearer wrong", "Basic " + secret, "Bearer " + "x".repeat(2048)]) {
      expect((await GET(request(auth))).status).toBe(401);
    }
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(request("Bearer " + secret))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "short");
    expect((await GET(request("Bearer short"))).status).toBe(401);
    expect(mocks.config).not.toHaveBeenCalled();
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it("does not invoke dispatch while rollout is disabled", async () => {
    const response = await GET(request("Bearer " + secret));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ available: false });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it("returns aggregate counts only once the shared gate permits it", async () => {
    mocks.config.mockReturnValue(config);
    const counts = { discovered: 2, claimed: 2, accepted: 1, pending: 1, discarded: 0, lostLease: 0 };
    mocks.run.mockResolvedValue(counts);
    expect(await (await GET(request("Bearer " + secret))).json()).toEqual({ available: true, ...counts });
    expect(mocks.run).toHaveBeenCalledExactlyOnceWith(config);
  });

  it("sanitizes batch failures", async () => {
    mocks.config.mockReturnValue(config);
    mocks.run.mockRejectedValue(new Error("private endpoint and key"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await GET(request("Bearer " + secret));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Dispatch unavailable." });
      expect(log).toHaveBeenCalledExactlyOnceWith("[ptahx:push-dispatch] batch unavailable");
    } finally { log.mockRestore(); }
  });
});
