import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { cleanupTemporaryMedia } from "@/lib/uploads/temporary-media-cleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return NextResponse.json({error:"Unauthorized"}, {status:401});
  }
  try {
    const result = await cleanupTemporaryMedia();
    return NextResponse.json(result, {status:result.failed ? 503 : 200});
  } catch {
    return NextResponse.json({error:"Media cleanup failed"}, {status:503});
  }
}
