import { ACTIVITY_VIEWER_HEADER, matchesActivityViewer } from "@/lib/notifications/polling";
import { getCurrentUser } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";
import { socialPostWhere, socialAuthorWhere } from "@/lib/data/social-posts";
import { getResolvedDataMode } from "@/lib/env";
import { getVisibleNewsWhere } from "@/lib/data/news";
import { resolveNotificationActions } from "@/lib/notifications/action-url";
import { socialPostPath } from "@/lib/social/contracts";
import { ACTIVITY_LIMIT, ACTIVITY_WINDOW_MS, type ActivityBanner, type ActivityBannerSnapshot } from "@/lib/notifications/activity-banners";
import { unstable_rethrow } from "next/navigation";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

async function recentNotifications(userId: string, since: Date): Promise<ActivityBanner[]> {
  const rows = await getPrisma().notification.findMany({
    where: {
      userId, readAt: null, createdAt: { gte: since },
      OR: [
        { type: { in: ["MESSAGE", "NEW_MESSAGE", "MESSAGE_REQUEST_RECEIVED", "CONNECTION", "CONNECTION_REQUEST_RECEIVED", "CONNECTION_REQUEST_ACCEPTED", "CONNECTION_REQUEST_DECLINED", "PROPOSAL", "PROPOSAL_UPDATE", "DEAL", "DEAL_UPDATE", "REVIEW", "SUPPORT", "SUPPORT_REPLY", "OPPORTUNITY_RESPONSE", "MODERATION", "MODERATION_UPDATE"] } },
        getVisibleNewsWhere(userId),
      ],
    },
    select: { id: true, type: true, actionUrl: true, metadata: true, body: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: ACTIVITY_LIMIT,
  });
  const actions = await resolveNotificationActions(userId, rows);
  return rows.flatMap((row): ActivityBanner[] => {
    if (row.type === "SYSTEM" || row.type === "BROADCAST") {
      return [{ id: `notification:${row.id}`, notificationId: row.id, kind: "activity", title: "PtahX announcement", body: "Open News to view this announcement.", href: "/app/news" }];
    }
    const action = actions.get(row.id);
    const message = ["MESSAGE", "NEW_MESSAGE", "MESSAGE_REQUEST_RECEIVED"].includes(row.type);
    // Recheck exact message authorization before revealing even the sender name.
    if (message) {
      if (!action?.available) return [];
      return [{ id: `notification:${row.id}`, notificationId: row.id, kind: "message", title: "New message", body: row.body.slice(0, 120), href: action.href }];
    }
    if (action && !action.available && action.reason === "unsafe") return [];
    const title = row.type.startsWith("CONNECTION") ? "Connection update" :
      row.type.startsWith("PROPOSAL") ? "Proposal update" :
      row.type.startsWith("DEAL") ? "Agreement update" :
      row.type === "REVIEW" ? "New review" :
      row.type === "SUPPORT_REPLY" ? "Support reply" :
      row.type === "SUPPORT" ? "Support update" :
      row.type.startsWith("MODERATION") ? "Moderation update" : "Opportunity update";
    // Generic copy avoids exposing historical content after a permission change.
    return [{ id: `notification:${row.id}`, notificationId: row.id, kind: "activity", title, body: "Open PtahX to view this update.", href: action?.available ? action.href : "/app/notifications" }];
  });
}

async function recentConnectionPosts(userId: string, since: Date): Promise<ActivityBanner[]> {
  const rows = await getPrisma().post.findMany({
    where: {
      ...socialPostWhere(userId),
      publishedAt: { gte: since },
      author: {
        ...socialAuthorWhere(userId),
        id: { not: userId },
        AND: [{ OR: [
          { connectionsSent: { some: { receiverId: userId, status: "ACCEPTED", updatedAt: { lte: new Date() } } } },
          { connectionsReceived: { some: { requesterId: userId, status: "ACCEPTED", updatedAt: { lte: new Date() } } } },
        ] }],
      },
    },
    select: { id: true, author: { select: { name: true } } },
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: ACTIVITY_LIMIT,
  });
  return rows.map((row) => ({ id: `post:${row.id}`, kind: "post", title: "New connection post", body: `${row.author.name.slice(0, 80)} shared an update.`, href: socialPostPath(row.id) }));
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401, headers });
  if (!matchesActivityViewer(request, user.id)) return Response.json({ error: "Account changed." }, { status: 409, headers });
  const viewerHeaders = { ...headers, [ACTIVITY_VIEWER_HEADER]: user.id };
  if (getResolvedDataMode() === "mock") return Response.json({ notifications: [], posts: [] }, { headers: viewerHeaders });
  const includePosts = new URL(request.url).searchParams.get("posts") !== "0";
  const since = new Date(Date.now() - ACTIVITY_WINDOW_MS);
  const [notifications, posts] = await Promise.allSettled([recentNotifications(user.id, since), includePosts ? recentConnectionPosts(user.id, since) : Promise.resolve([])]);
  for (const result of [notifications, posts]) {
    if (result.status === "rejected") {
      unstable_rethrow(result.reason);
      console.error("[ptahx:activity-banners] source unavailable");
    }
  }
  const snapshot: ActivityBannerSnapshot = {
    notifications: notifications.status === "fulfilled" ? notifications.value : null,
    posts: posts.status === "fulfilled" ? posts.value : null,
  };
  return Response.json(snapshot, { headers: viewerHeaders });
}
