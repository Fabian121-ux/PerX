import { ACTIVITY_VIEWER_HEADER, matchesActivityViewer } from "@/lib/notifications/polling";
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/session";
import { getUnreadCounts } from "@/lib/data/unread-counts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      {
        generalActivity: 0,
        pendingConnectionRequests: 0,
        unreadConversations: 0,
        unreadNews: 0,
      },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  if (!matchesActivityViewer(request, user.id)) return NextResponse.json({ error: "Account changed." }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json(await getUnreadCounts(user.id), {
    headers: { "Cache-Control": "private, no-store", [ACTIVITY_VIEWER_HEADER]: user.id },
  });
}
