import { createECDH, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import webPush from "web-push";
import { sendPrivateActivitySignal } from "@/lib/notifications/push-transport";

vi.mock("server-only", () => ({}));

const client = createECDH("prime256v1");
client.generateKeys();
const vapid = { subject: "mailto:push@example.invalid", ...webPush.generateVAPIDKeys() };
const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/fixture",
  p256dh: client.getPublicKey().toString("base64url"),
  auth: randomBytes(16).toString("base64url"),
  expiresAt: null,
};
afterEach(() => vi.unstubAllGlobals());

describe("private Web Push transport", () => {
  it("generates encrypted request bytes and forbids redirects with bounded TTL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendPrivateActivitySignal(subscription, vapid)).toEqual({ status: "accepted" });
    const [url, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init.headers);
    expect(url).toBe(subscription.endpoint);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(headers.get("ttl")).toBe("300");
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(headers.get("authorization")).toMatch(/^vapid /i);
    expect(headers.get("topic")).toBe("ptahx-activity");
    expect(init.body.byteLength).toBeGreaterThan(0);
    expect(Buffer.from(init.body).toString()).not.toContain("ptahx-activity");
  });
  it("does not contact invalid or expired endpoints", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendPrivateActivitySignal({ ...subscription, endpoint: "https://example.invalid/x" }, vapid)).toEqual({ status: "invalid" });
    expect(await sendPrivateActivitySignal({ ...subscription, expiresAt: new Date(0) }, vapid)).toEqual({ status: "expired" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("classifies provider expiry, retry and permanent failure", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 410 }));
    expect(await sendPrivateActivitySignal(subscription, vapid)).toEqual({ status: "expired" });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "30" } }));
    expect(await sendPrivateActivitySignal(subscription, vapid)).toEqual({ status: "retry", retryAfter: "30" });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect(await sendPrivateActivitySignal(subscription, vapid)).toEqual({ status: "retry", retryAfter: null });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect(await sendPrivateActivitySignal(subscription, vapid)).toEqual({ status: "rejected", code: 403 });
    fetchMock.mockRejectedValueOnce(new Error("transport failure"));
    expect(await sendPrivateActivitySignal(subscription, vapid)).toEqual({ status: "retry", retryAfter: null });
  });
});
