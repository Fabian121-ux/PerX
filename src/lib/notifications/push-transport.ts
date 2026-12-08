import "server-only";
import webPush from "web-push";
import { parsePushSubscription } from "./push-subscription";

export type PushVapidConfig = {
  subject: string;
  publicKey: string;
  privateKey: string;
};
export type PushTransportResult =
  | { status: "accepted" }
  | { status: "expired" }
  | { status: "invalid" }
  | { status: "retry"; retryAfter: string | null }
  | { status: "rejected"; code: number };

const SIGNAL = JSON.stringify({ type: "ptahx-activity", version: 1 });
export const PUSH_TTL_SECONDS = 300;
export const PUSH_TIMEOUT_MS = 8_000;

// This is a transport primitive only. A future dispatcher must separately
// check current session/account eligibility and durable claim ownership.
export async function sendPrivateActivitySignal(
  stored: { endpoint: string; p256dh: string; auth: string; expiresAt: Date | null },
  vapidDetails: PushVapidConfig,
): Promise<PushTransportResult> {
  if (stored.expiresAt && stored.expiresAt.getTime() <= Date.now()) return { status: "expired" };
  const subscription = parsePushSubscription({
    endpoint: stored.endpoint,
    expirationTime: stored.expiresAt?.getTime() ?? null,
    keys: { p256dh: stored.p256dh, auth: stored.auth },
  });
  if (!subscription) return { status: "invalid" };

  // Use library-generated encryption/VAPID headers, not bespoke cryptography.
  // Keep transport separate to enforce no redirects and an absolute deadline.
  let details: ReturnType<typeof webPush.generateRequestDetails>;
  try {
    details = webPush.generateRequestDetails({
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    }, SIGNAL, {
      vapidDetails,
      TTL: PUSH_TTL_SECONDS,
      urgency: "normal",
      topic: "ptahx-activity",
      contentEncoding: "aes128gcm",
    });
  } catch { return { status: "invalid" }; }

  if (details.endpoint !== subscription.endpoint || details.method !== "POST") return { status: "invalid" };

  try {
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: Object.fromEntries(Object.entries(details.headers).map(([key, value]) => [key, String(value)])),
      body: details.body ? Uint8Array.from(details.body).buffer : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    const code = response.status;
    const retryAfter = response.headers.get("retry-after");
    // Do not retain provider response bodies (may include endpoint details).
    await response.body?.cancel().catch(() => undefined);
    if (code >= 200 && code < 300) return { status: "accepted" };
    if (code === 404 || code === 410) return { status: "expired" };
    if (code === 429 || code >= 500) return { status: "retry", retryAfter };
    return { status: "rejected", code };
  } catch {
    return { status: "retry", retryAfter: null };
  }
}
