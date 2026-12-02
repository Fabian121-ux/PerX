import Link from "next/link";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { notFound, unstable_rethrow } from "next/navigation";
import { PublicPageShell } from "@/components/standard-page";
import { getCurrentUser } from "@/lib/auth/session";
import { getSocialPost } from "@/lib/data/social-posts";
import { SocialPostCard } from "@/components/social/social-post-card";
import { SocialCommentsList } from "@/components/social/social-comments-list";
import { SocialForm } from "@/components/social/social-form";
import {
  createCommentAction,
  editPostAction,
  deletePostAction,
} from "@/features/social/actions";
import {
  POST_MAX_LENGTH,
  COMMENT_MAX_LENGTH,
  socialPostPath,
  socialSignInPath,
} from "@/lib/social/contracts";
import { logServerDataError } from "@/lib/logging/runtime";
export const dynamic = "force-dynamic";
export default async function PostPage({
  params,
  searchParams,
}: {
  params: Promise<{ postId: string }>;
  searchParams: Promise<{ cursor?: string }>;
}) {
  const { postId } = await params;
  const { cursor } = await searchParams;
  const user = await getCurrentUser();
  let detail;
  try {
    detail = await getSocialPost(postId, user?.id, cursor);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof Error && error.message.startsWith("Invalid cursor"))
      notFound();
    logServerDataError({
      error,
      operation: "social post detail",
      route: "/posts/[postId]",
    });
    return (
      <PublicPageShell>
        <main className="mx-auto max-w-[640px] p-4">
          <h1>Post temporarily unavailable</h1>
          <p>Please try again shortly.</p>
        </main>
      </PublicPageShell>
    );
  }
  if (!detail) notFound();
  return (
    <PublicPageShell>
      <main className="mx-auto grid min-w-0 max-w-[640px] gap-4 px-2 py-4 sm:px-4">
        <div className="flex items-center gap-2">
          <Link href={user ? "/app" : "/posts"} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><ArrowLeft aria-hidden size={18} /> Community</Link>
          <h1 className="text-sm font-bold text-[color:var(--px-text)]">Post</h1>
        </div>
        <SocialPostCard post={detail.post} viewerId={user?.id} fullBody />
        {user?.id === detail.post.author.id && (
          <section
            className="grid gap-4 rounded-xl border border-[color:var(--px-border)] p-4"
            aria-label="Manage your post"
          >
            <details>
              <summary className="min-h-11 cursor-pointer font-semibold">
                Edit post
              </summary>
              <SocialForm
                action={editPostAction}
                fields={{ postId }}
                label="Save post"
                inputLabel="Post text"
                initialBody={detail.post.body}
                maxLength={POST_MAX_LENGTH}
              />
            </details>
            <SocialForm
              action={deletePostAction}
              fields={{ postId }}
              label="Delete post"
              deletedPost
            />
          </section>
        )}
        <section
          id="comments"
          className="grid min-w-0 scroll-mt-24 gap-3 rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-3 sm:p-5"
          aria-label="Comments"
        >
          <h2 className="flex items-center gap-2 text-base font-bold"><MessageCircle aria-hidden size={20} />Comments <span className="text-sm font-normal text-[color:var(--px-text-muted)]">{detail.post.commentCount}</span></h2>
          {user ? (
            <SocialForm
              action={createCommentAction}
              fields={{ postId }}
              label="Post comment"
              inputLabel="Your comment"
              maxLength={COMMENT_MAX_LENGTH}
              compact
              placeholder="Add to the conversation…"
              draftKey={`ptahx:comment-draft:${user.id}:${postId}`}
            />
          ) : (
            <Link
              className="py-3 font-semibold"
              href={socialSignInPath(postId)}
            >
              Sign in to write a comment
            </Link>
          )}
          <SocialCommentsList comments={detail.comments} postId={postId} viewerId={user?.id} />
          {detail.nextCursor && (
            <Link
              href={`${socialPostPath(postId)}?cursor=${encodeURIComponent(detail.nextCursor)}#comments`}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--px-border)] text-sm font-semibold text-[color:var(--px-primary-ink)] hover:bg-[color:var(--px-muted)]"
            >
              More comments
            </Link>
          )}
        </section>
      </main>
    </PublicPageShell>
  );
}
