import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getSocialPost } from "@/lib/data/social-posts";
import { decodeCursor } from "@/lib/data/cursor";
import { logServerDataError } from "@/lib/logging/runtime";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const postId = params.get("postId");
  const cursor = params.get("cursor");
  if (!postId || postId.length > 128 || (cursor && !decodeCursor(cursor))) {
    return NextResponse.json({ error: "Invalid comment request." }, { status: 400, headers });
  }
  const viewer = await getCurrentUser();
  try {
    const detail = await getSocialPost(postId, viewer?.id, cursor ?? undefined, "desc");
    if (!detail) return NextResponse.json({ error: "This post is unavailable." }, { status: 404, headers });
    return NextResponse.json({ comments: detail.comments, nextCursor: detail.nextCursor, count: detail.post.commentCount }, { headers });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof Error && error.message.startsWith("Invalid cursor")) {
      return NextResponse.json({ error: "Invalid comment cursor." }, { status: 400, headers });
    }
    logServerDataError({ error, operation: "social comments", route: "/api/social-comments" });
    return NextResponse.json({ error: "Comments temporarily unavailable." }, { status: 503, headers });
  }
}
