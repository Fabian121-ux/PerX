import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint, parsePushSubscription } from "@/lib/notifications/push-subscription";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
const keys = { p256dh: ecdh.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") };
const endpoint = "https://fcm.googleapis.com/fcm/send/fixture-token";
const subscription = { endpoint, keys, expirationTime: null };

describe("Web Push subscription validation", () => {
  it("allows only supported HTTPS push endpoints", () => {
    for (const url of [endpoint, "https://updates.push.services.mozilla.com/wpush/v2/fixture", "https://web.push.apple.com/fixture"]) {
      expect(isAllowedPushEndpoint(url)).toBe(true);
    }
    for (const url of [
      "http://fcm.googleapis.com/fcm/send/fixture", "https://127.0.0.1/fixture",
      "https://fcm.googleapis.com.example.com/fcm/send/fixture",
      "https://fcm.googleapis.com@other.example/fcm/send/fixture",
      "https://fcm.googleapis.com:444/fcm/send/fixture",
      "https://fcm.googleapis.com/fcm/send/fixture?redirect=other",
      "https://fcm.googleapis.com/fcm/send/../fixture",
      "https://fcm.googleapis.com/fcm/send/fixture#fragment",
      "https://fcm.googleapis.com/other-api",
    ]) expect(isAllowedPushEndpoint(url)).toBe(false);
  });
  it("normalizes validated subscription keys and hashes the endpoint", () => {
    expect(parsePushSubscription(subscription)).toEqual({
      endpoint, endpointHash: expect.stringMatching(/^[a-f0-9]{64}$/), ...keys, expiresAt: null,
    });
  });
  it("rejects invalid cryptographic points, noncanonical keys, expired and malformed subscriptions", () => {
    const invalidPoint = Buffer.alloc(65);
    invalidPoint[0] = 4;
    for (const value of [
      null, [], {}, { ...subscription, endpoint: "https://example.com/private" },
      { ...subscription, keys: { ...keys, p256dh: invalidPoint.toString("base64url") } },
      { ...subscription, keys: { ...keys, auth: "short" } },
      { ...subscription, keys: { ...keys, auth: keys.auth + "==" } },
      { ...subscription, expirationTime: 1000 },
      { ...subscription, expirationTime: "never" },
    ]) expect(parsePushSubscription(value, 2000)).toBeNull();
    expect(parsePushSubscription({ ...subscription, expirationTime: 3000 }, 2000)?.expiresAt).toEqual(new Date(3000));
  });
});
