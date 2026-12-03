import Link from "next/link";

import { AdminSection } from "@/components/admin-section";
import { SocialModerationForm } from "@/components/social/moderation-form";
import { requireCapabilityOrNotFound } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";
import {
  createCursorPage,
  normalizeCursorPageParams,
} from "@/lib/data/cursor";
import type { Prisma } from "@/generated/prisma/client";

type SocialModerationItem = {
  id: string;
  targetId: string;
  targetType: "post" | "comment";
  body: string;
  createdAt: Date;
  moderationStatus: string;
  deletedAt: Date | null;
  author: { id: string; name: string; username: string };
};

export default async function SocialModerationPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; cursor?: string; view?: string; kind?: string }>;
}) {
  await requireCapabilityOrNotFound("admin:moderate");
  const params = await searchParams;
  const exactId = params.id?.trim().slice(0, 128);
  const view = ["all", "review", "published", "hidden", "removed"].includes(params.view ?? "") ? params.view! : "all";
  const kind = params.kind === "post" || params.kind === "comment" ? params.kind : "all";
  const scope = `admin:social:${view}:${kind}`;
  const listHref = (nextCursor?: string | null) => {
    const query = new URLSearchParams({ view, kind });
    if (nextCursor) query.set("cursor", nextCursor);
    return `/admin/social?${query.toString()}`;
  };
  const { cursor, pageSize, requestedCursor } = normalizeCursorPageParams(
    { cursor: exactId ? undefined : params.cursor, pageSize: 20 },
    scope,
  );

  // Cursor ID is namespaced because posts and comments live in separate
  // canonical tables and can theoretically share the same ID.
  let cursorType: "post" | "comment" | null = null;
  let cursorRecordId: string | null = null;
  if (cursor) {
    const separator = cursor.id.indexOf(":");
    const type = cursor.id.slice(0, separator);
    const recordId = cursor.id.slice(separator + 1);
    if (
      separator < 1 ||
      (type !== "post" && type !== "comment") ||
      !recordId
    ) {
      throw new Error("Invalid social moderation cursor.");
    }
    cursorType = type;
    cursorRecordId = recordId;
  }

  const afterCursor = (targetType: "post" | "comment") => {
    if (!cursor || !cursorRecordId || !cursorType) return undefined;
    return {
      OR: [
        { createdAt: { lt: cursor.timestamp } },
        { createdAt: cursor.timestamp, id: { lt: cursorRecordId } },
        ...(targetType < cursorType
          ? [{ createdAt: cursor.timestamp, id: cursorRecordId }]
          : []),
      ],
    };
  };

  const statusFilter: Pick<Prisma.PostWhereInput, "moderationStatus"> = exactId || view === "all" || view === "removed" ? {}
    : view === "published" ? { moderationStatus: "APPROVED" }
    : view === "hidden" ? { moderationStatus: "REJECTED" }
    : { moderationStatus: { in: ["PENDING", "FLAGGED"] } };
  const removalFilter = exactId ? {} : view === "removed" ? { deletedAt: { not: null } } : { deletedAt: null };
  const postWhere: Prisma.PostWhereInput = {
    ...removalFilter, ...statusFilter,
    ...(!exactId && view === "published" ? { status: "PUBLISHED" as const, publishedAt: { not: null } } : {}),
    ...(exactId ? { id: exactId } : {}),
    ...(afterCursor("post") ? { AND: [afterCursor("post") as Prisma.PostWhereInput] } : {}),
  };
  const commentWhere: Prisma.PostCommentWhereInput = {
    ...removalFilter, ...statusFilter,
    ...(!exactId && view === "published" ? { post: { status: "PUBLISHED" as const, moderationStatus: "APPROVED" as const, deletedAt: null, publishedAt: { not: null } } } : {}),
    ...(exactId ? { id: exactId } : {}),
    ...(afterCursor("comment") ? { AND: [afterCursor("comment") as Prisma.PostCommentWhereInput] } : {}),
  };

  const [posts, comments] = await Promise.all([
    kind === "comment" && !exactId ? Promise.resolve([]) : getPrisma().post.findMany({
      where: postWhere,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        body: true,
        createdAt: true,
        moderationStatus: true,
        deletedAt: true,
        author: { select: { id: true, name: true, username: true } },
      },
      take: pageSize + 1,
    }),
    kind === "post" && !exactId ? Promise.resolve([]) : getPrisma().postComment.findMany({
      where: commentWhere,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        body: true,
        createdAt: true,
        moderationStatus: true,
        deletedAt: true,
        author: { select: { id: true, name: true, username: true } },
      },
      take: pageSize + 1,
    }),
  ]);

  const merged: SocialModerationItem[] = [
    ...posts.map((post) => ({
      ...post,
      id: `post:${post.id}`,
      targetId: post.id,
      targetType: "post" as const,
    })),
    ...comments.map((comment) => ({
      ...comment,
      id: `comment:${comment.id}`,
      targetId: comment.id,
      targetType: "comment" as const,
    })),
  ].sort(
    (left, right) =>
      right.createdAt.getTime() - left.createdAt.getTime() ||
      right.targetId.localeCompare(left.targetId) ||
      right.targetType.localeCompare(left.targetType),
  );

  const hasNextPage = !exactId && merged.length > pageSize;
  const items = hasNextPage ? merged.slice(0, pageSize) : merged;
  const page = createCursorPage(items, {
    cursor: requestedCursor,
    getTimestamp: (item) => item.createdAt,
    hasNextPage,
    nextCursorItem: items.at(-1),
    pageSize,
    scope,
  });

  return (
    <AdminSection
      title="Community content management"
      description="Browse posts and comments, hide or restore content, and remove content when necessary. Every decision is recorded with a reason."
    >
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">Visibility<select name="view" defaultValue={view} className="min-h-11 rounded-lg border border-white/20 bg-slate-900 px-3 text-white"><option value="all">All active content</option><option value="published">Published</option><option value="review">Needs review</option><option value="hidden">Hidden</option><option value="removed">Removed</option></select></label>
        <label className="grid gap-1 text-sm">Content type<select name="kind" defaultValue={kind} className="min-h-11 rounded-lg border border-white/20 bg-slate-900 px-3 text-white"><option value="all">Posts and comments</option><option value="post">Posts</option><option value="comment">Comments</option></select></label>
        <label className="grid gap-1 text-sm">
          Content ID (optional)
          <input
            className="min-h-11 w-full min-w-0 rounded-lg border border-white/20 bg-slate-900 px-3 py-2 text-white outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 sm:w-auto"
            name="id"
            maxLength={128}
            defaultValue={exactId}
          />
        </label>
        <button
          className="min-h-11 rounded-lg border border-cyan-300/30 bg-cyan-300/10 px-4 font-semibold text-white transition hover:bg-cyan-300/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          type="submit"
        >
          Apply filters
        </button>
        {exactId ? (
          <Link
            className="inline-flex min-h-11 items-center rounded-lg border border-white/20 bg-white/5 px-4 text-sm font-semibold text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            href="/admin/social"
          >
            Clear search
          </Link>
        ) : null}
      </form>
      <p className="mb-3 text-sm text-[color:var(--px-text-muted)]">
        {exactId
          ? "Showing the exact matching post or comment, if it exists."
          : "Showing the selected content and visibility filters. Results are paginated."}
      </p>
      {items.length ? (
        <div className="grid gap-4">
          {items.map((item) => (
            <section
              className="min-w-0 rounded-xl border p-4"
              key={item.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide">
                  {item.targetType} · {item.deletedAt ? "REMOVED" : item.moderationStatus}
                </p>
                <time
                  className="text-xs text-[color:var(--px-text-muted)]"
                  dateTime={item.createdAt.toISOString()}
                >
                  {item.createdAt.toLocaleString()}
                </time>
              </div>
              <p className="mt-1 break-words text-xs text-[color:var(--px-text-muted)] [overflow-wrap:anywhere]">
                <Link
                  className="font-semibold hover:underline"
                  href={`/admin/users/${item.author.id}`}
                >
                  @{item.author.username}
                </Link>
                {" · "}
                {item.author.name}
                {" · "}
                {item.targetId}
              </p>
              <p className="my-3 whitespace-pre-wrap break-words text-sm">
                {item.body}
              </p>
              {item.deletedAt ? <p className="text-xs text-[color:var(--px-text-muted)]">Removed from public view. Retained for audit.</p> : <SocialModerationForm key={`${item.id}:${item.moderationStatus}`} targetId={item.targetId} targetType={item.targetType} moderationStatus={item.moderationStatus} />}
            </section>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border p-6 text-sm text-[color:var(--px-text-muted)]">
          {exactId
            ? "No matching content was found."
            : "No content matches these filters."}
        </div>
      )}
      {!exactId && (page.cursor || page.nextCursor) ? <nav aria-label="Social moderation pagination" className="mt-5 flex flex-wrap gap-3">{page.cursor ? <Link className="min-h-11 px-3 py-2 font-semibold" href={listHref()}>First page</Link> : null}{page.nextCursor ? <Link className="min-h-11 px-3 py-2 font-semibold" href={listHref(page.nextCursor)}>Next</Link> : null}</nav> : null}
    </AdminSection>
  );
}
