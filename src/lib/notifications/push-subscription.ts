import { createHash, ECDH } from "node:crypto";

export type ValidatedPushSubscription = {
  endpoint: string;
  endpointHash: string;
  p256dh: string;
  auth: string;
  expiresAt: Date | null;
};

/** Restrict future outbound requests to known browser push providers.
 * Revalidate at the send boundary and never follow redirects.
 */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2048 || /[\s\\]/.test(endpoint)) return false;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        url.hash || url.search || url.href !== endpoint) return false;
    if (url.hostname === "fcm.googleapis.com") return /^\/fcm\/send\/[^/]+$/.test(url.pathname);
    if (url.hostname === "updates.push.services.mozilla.com") return /^\/wpush\/v[12]\/[^/]+$/.test(url.pathname);
    return url.hostname === "web.push.apple.com" && url.pathname.length > 1;
  } catch { return false; }
}

function canonicalKey(input: unknown, bytes: number): Buffer | null {
  if (typeof input !== "string" || input.length > 100 || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const value = Buffer.from(input, "base64url");
  return value.length === bytes && value.toString("base64url") === input ? value : null;
}

export function parsePushSubscription(input: unknown, now = Date.now()): ValidatedPushSubscription | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  if (typeof record.endpoint !== "string" || !isAllowedPushEndpoint(record.endpoint)) return null;
  if (typeof record.keys !== "object" || record.keys === null) return null;
  const keys = record.keys as Record<string, unknown>;
  const publicKey = canonicalKey(keys.p256dh, 65);
  const auth = canonicalKey(keys.auth, 16);
  if (!publicKey || publicKey[0] !== 4 || !auth) return null;
  try { ECDH.convertKey(publicKey, "prime256v1"); } catch { return null; }
  let expiresAt: Date | null = null;
  if (record.expirationTime !== undefined && record.expirationTime !== null) {
    if (typeof record.expirationTime !== "number" || !Number.isSafeInteger(record.expirationTime) ||
        record.expirationTime <= now || record.expirationTime > 8.64e15) return null;
    expiresAt = new Date(record.expirationTime);
  }
  return {
    endpoint: record.endpoint,
    endpointHash: createHash("sha256").update(record.endpoint).digest("hex"),
    p256dh: publicKey.toString("base64url"),
    auth: auth.toString("base64url"),
    expiresAt,
  };
}
