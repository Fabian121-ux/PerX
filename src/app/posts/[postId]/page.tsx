import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, unstable_rethrow } from "next/navigation";
import { PublicPageShell } from "@/components/standard-page";
import { getCurrentUser } from "@/lib/auth/session";
import { getSocialPostSummary } from "@/lib/data/social-posts";
import { SocialPostCard } from "@/components/social/social-post-card";
import { SocialForm } from "@/components/social/social-form";
import {
  editPostAction,
  deletePostAction,
} from "@/features/social/actions";
import {
  POST_MAX_LENGTH,
} from "@/lib/social/contracts";
import { logServerDataError } from "@/lib/logging/runtime";
export const dynamic = "force-dynamic";
export default async function PostPage({
  params,
}: {
  params: Promise<{ postId: string }>;
}) {
  const { postId } = await params;
  const user = await getCurrentUser();
  let detail;
  try {
    detail = await getSocialPostSummary(postId, user?.id);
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
        <SocialPostCard post={detail} viewerId={user?.id} fullBody flat />
        {user?.id === detail.author.id && (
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
                initialBody={detail.body}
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
      </main>
    </PublicPageShell>
  );
}
