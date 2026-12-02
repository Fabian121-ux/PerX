"use client";
import Link from "next/link";
import { useActionState, useCallback, useState, type ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar";
import { ShareButton } from "@/components/feed/share-button";
import { SocialAuthorActions } from "@/components/social/social-author-actions";
import { ChevronDown, HandHeart, Lightbulb, Loader2, MessageCircle, PartyPopper, ThumbsUp } from "lucide-react";
import { setPostReactionAction } from "@/features/social/actions";
import {
  reactionKinds,
  reactionLabels,
  socialPostPath,
  socialSignInPath,
  type ReactionKind,
  type SocialFormState,
  type SocialPostView,
} from "@/lib/social/contracts";

const reactionIcons = {
  LIKE: ThumbsUp,
  CELEBRATE: PartyPopper,
  SUPPORT: HandHeart,
  INSIGHTFUL: Lightbulb,
} satisfies Record<ReactionKind, typeof ThumbsUp>;

function ReactionIcon({ kind, active = false }: { kind: ReactionKind; active?: boolean }) {
  const Icon = reactionIcons[kind];
  return <Icon aria-hidden="true" size={17} strokeWidth={active ? 2.75 : 2} fill={active && kind === "LIKE" ? "currentColor" : "none"} />;
}

export function SocialPostCard({
  post,
  viewerId,
  onBlocked,
}: {
  post: SocialPostView;
  viewerId?: string;
  onBlocked?: (authorId: string) => void;
}) {
  const [hidden, setHidden] = useState(false);
  // Server props are authoritative. A confirmed local mutation overlays only
  // the server snapshot that produced it; a refreshed snapshot wins naturally
  // without syncing props into state in an effect.
  const [confirmed, setConfirmed] = useState<{
    postId: string;
    baseReaction: ReactionKind | null;
    baseCount: number;
    reaction: ReactionKind | null;
    count: number;
  } | null>(null);
  const serverReaction = post.viewerReaction ?? null;
  const currentSnapshot = confirmed?.postId === post.id &&
    confirmed.baseReaction === serverReaction &&
    confirmed.baseCount === post.reactionCount;
  const engagement = currentSnapshot
    ? { reaction: confirmed.reaction, count: confirmed.count }
    : { reaction: serverReaction, count: post.reactionCount };
  const onReactionCommitted = useCallback((next: ReactionKind | null) => {
    setConfirmed((previous) => {
      const matches = previous?.postId === post.id &&
        previous.baseReaction === serverReaction &&
        previous.baseCount === post.reactionCount;
      const previousReaction = matches ? previous.reaction : serverReaction;
      const previousCount = matches ? previous.count : post.reactionCount;
      return {
        postId: post.id,
        baseReaction: serverReaction,
        baseCount: post.reactionCount,
        reaction: next,
        count: Math.max(0, previousCount + Number(next !== null) - Number(previousReaction !== null)),
      };
    });
  }, [post.id, post.reactionCount, serverReaction]);
  const authenticated = "viewerReaction" in post;
  if (hidden) return null;
  const path = socialPostPath(post.id);
  return (
    <article
      data-social-post-id={post.id}
      className="min-w-0 overflow-hidden rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-3.5 pt-4 pb-1 sm:px-5"
    >
      <header className="mb-2 flex min-w-0 items-center gap-2.5">
        <Link
          aria-label={`View ${post.author.name} profile`}
          className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
          href={`/u/${encodeURIComponent(post.author.username)}`}
          prefetch={false}
        >
          <Avatar name={post.author.name} src={post.author.imageUrl} size={40} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link
            className="block truncate text-sm font-bold text-[color:var(--px-text)] hover:text-[color:var(--px-primary)]"
            href={`/u/${encodeURIComponent(post.author.username)}`}
            prefetch={false}
          >
            {post.author.name}
          </Link>
          <time
            className="text-xs text-[color:var(--px-text-muted)]"
            dateTime={post.publishedAt}
          >
            {new Date(post.publishedAt).toLocaleDateString("en-GB", {
              timeZone: "UTC",
            })}
          </time>
        </div>
        {authenticated && viewerId && viewerId !== post.author.id ? (
          <SocialAuthorActions
            authorId={post.author.id}
            authorName={post.author.name}
            username={post.author.username}
            reportContent={{ kind: "POST", id: post.id }}
            onBlocked={(authorId) => {
              setHidden(true);
              onBlocked?.(authorId);
            }}
          />
        ) : null}
      </header>
      <Link href={path} prefetch={false} aria-label="Open post" className="block rounded-xl py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">
        <p className="whitespace-pre-wrap break-words text-[15px] leading-6 text-[color:var(--px-text)] [overflow-wrap:anywhere]">
          {post.body}
        </p>
      </Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 py-2 text-xs text-[color:var(--px-text-muted)]">
        <span data-testid="reaction-count" aria-live="polite">{engagement.count} reactions</span>
        <Link href={`${path}#comments`} prefetch={false} data-testid="comment-count">
          {post.commentCount} comments
        </Link>
      </div>
      <div className="border-t border-[color:var(--px-border)] py-1">
        {authenticated ? (
          <ReactionControls post={post} currentReaction={engagement.reaction} onCommitted={onReactionCommitted}>
            <PostActions path={path} postId={post.id} authenticated />
          </ReactionControls>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-1">
            <Link
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
              aria-label="Sign in to react"
              href={socialSignInPath(post.id)}
            >
              <ReactionIcon kind="LIKE" />
              Sign in to react
            </Link>
            <PostActions path={path} postId={post.id} authenticated={false} />
          </div>
        )}
      </div>
    </article>
  );
}
function PostActions({ path, postId, authenticated }: { path: string; postId: string; authenticated: boolean }) {
  return (
    <>
      <Link
        className="inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] hover:text-[color:var(--px-primary-ink)] active:bg-[color:var(--px-primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] sm:text-sm"
        href={authenticated ? `${path}#comments` : socialSignInPath(postId)}
        prefetch={false}
      >
        <MessageCircle aria-hidden size={18} />
        {authenticated ? "Comment" : "Sign in to comment"}
      </Link>
      <ShareButton href={path} />
    </>
  );
}

function ReactionControls({
  post,
  currentReaction,
  onCommitted,
  children,
}: {
  post: SocialPostView;
  currentReaction: ReactionKind | null;
  onCommitted: (next: ReactionKind | null) => void;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: SocialFormState, form: FormData) => {
    const result = await setPostReactionAction(previous, form);
    // The selected icon and count reflect only a confirmed database write.
    if (result.status === "success") {
      const kind = form.get("kind");
      onCommitted(kind === "" ? null : kind as ReactionKind);
      setExpanded(false);
    }
    return result;
  }, { status: "idle" });
  const primary = currentReaction ?? "LIKE";

  function reactionButton(kind: ReactionKind) {
    const selected = currentReaction === kind;
    return (
      <button
        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors active:scale-[0.97] motion-reduce:transform-none sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] disabled:opacity-60 ${
          selected
            ? "bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]"
            : "text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)]"
        }`}
        key={kind}
        name="kind"
        type="submit"
        value={selected ? "" : kind}
        aria-pressed={selected}
        aria-label={reactionLabels[kind]}
        title={selected ? `Remove ${reactionLabels[kind]} reaction` : reactionLabels[kind]}
        disabled={pending}
      >
        <ReactionIcon kind={kind} active={selected} />
        {reactionLabels[kind]}
      </button>
    );
  }

  return (
    <form action={submit} aria-busy={pending}>
      <input type="hidden" name="postId" value={post.id} />
      <div className="flex flex-wrap items-center gap-1">
        <div className="flex min-w-0 items-center gap-0.5">
        {reactionButton(primary)}
        <button
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] disabled:opacity-60"
          type="button"
          aria-expanded={expanded}
          aria-controls={`reaction-options-${post.id}`}
          disabled={pending}
          onClick={() => setExpanded((value) => !value)}
        >
          <span className="sr-only">More reactions</span>
          <ChevronDown aria-hidden size={14} className={expanded ? "rotate-180" : ""} />
        </button>
        </div>
        {children}
      </div>
      {pending ? <span role="status" className="flex items-center gap-1.5 px-2 py-1 text-xs text-[color:var(--px-text-muted)]"><Loader2 aria-hidden size={13} className="animate-spin motion-reduce:animate-none" /> Saving reaction…</span> : null}
      <div id={`reaction-options-${post.id}`} hidden={!expanded}>
        <div className="mt-1 flex flex-wrap gap-1 rounded-lg bg-[color:var(--px-surface-soft)] p-1">
          {reactionKinds.filter((kind) => kind !== primary).map(reactionButton)}
        </div>
      </div>
      {state.status === "error" && (
        <p role="alert" className="mt-1 text-xs text-[color:var(--px-error)]">
          {state.message}
        </p>
      )}
    </form>
  );
}
