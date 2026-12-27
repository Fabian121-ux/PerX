import { getCurrentSessionTokenHash, getCurrentUser } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env";
import { getPushEnrollmentConfig } from "@/lib/notifications/push-enrollment-config";
import { registerSessionPushSubscription, revokeSessionPushSubscription } from "@/lib/notifications/push-subscription-store";
import { ACTIVITY_VIEWER_HEADER } from "@/lib/notifications/polling";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 4096;

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers });
}

async function authorize(request: Request) {
  const user = await getCurrentUser();
  const tokenHash = await getCurrentSessionTokenHash();
  if (!user || !tokenHash) return { response: reply({ error: "Authentication required." }, 401) };
  if (request.headers.get(ACTIVITY_VIEWER_HEADER) !== user.id) {
    return { response: reply({ error: "Account changed." }, 409) };
  }
  return { userId: user.id, tokenHash };
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  try {
    return origin !== null && origin === new URL(getServerEnv().NEXT_PUBLIC_APP_URL).origin;
  } catch { return false; }
}

async function readSubscription(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new Error("Invalid content type");
  if (!request.body) throw new Error("Missing body");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) throw new Error("Body too large");
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if (auth.response) return auth.response;
  const config = getPushEnrollmentConfig();
  return reply(config ? { available: true, publicKey: config.publicKey } : { available: false });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return reply({ error: "Invalid origin." }, 403);
  const auth = await authorize(request);
  if (auth.response) return auth.response;
  if (!getPushEnrollmentConfig()) return reply({ error: "Closed-app notifications are not available yet." }, 503);
  let input: unknown;
  try { input = await readSubscription(request); }
  catch { return reply({ error: "Invalid subscription." }, 400); }
  const result = await registerSessionPushSubscription(auth.userId, auth.tokenHash, input);
  switch (result.status) {
    case "registered": return reply({ registered: true });
    case "invalid": return reply({ error: "Invalid subscription." }, 400);
    case "denied": return reply({ error: "Session unavailable." }, 403);
    case "conflict": return reply({ error: "This browser subscription is already registered." }, 409);
    default: return reply({ error: "Subscription unavailable." }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return reply({ error: "Invalid origin." }, 403);
  const auth = await authorize(request);
  if (auth.response) return auth.response;
  // Revocation remains available even if enrollment is disabled.
  try {
    await revokeSessionPushSubscription(auth.userId, auth.tokenHash);
    return reply({ revoked: true });
  } catch { return reply({ error: "Could not revoke subscription." }, 503); }
}
