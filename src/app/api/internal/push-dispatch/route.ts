import { timingSafeEqual } from "node:crypto";
import { getPushDispatchConfig } from "@/lib/notifications/push-enrollment-config";
import { runPushDispatchBatch } from "@/lib/notifications/push-dispatch";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;
const headers = { "Cache-Control": "private, no-store" };

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization");
  if (!secret || secret.length < 32 || !supplied || supplied.length > 1024) return false;
  const expected = Buffer.from("Bearer " + secret);
  const actual = Buffer.from(supplied);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Compatible with the existing hosting platform's authenticated cron GET.
// No schedule is registered, and the shared readiness gate is still closed.
export async function GET(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized." }, { status: 401, headers });
  const config = getPushDispatchConfig();
  if (!config) return Response.json({ available: false }, { status: 503, headers });
  try {
    const counts = await runPushDispatchBatch(config);
    return Response.json({ available: true, ...counts }, { headers });
  } catch {
    // Never return or log subscription endpoints, payloads or provider errors.
    console.error("[ptahx:push-dispatch] batch unavailable");
    return Response.json({ error: "Dispatch unavailable." }, { status: 503, headers });
  }
}
