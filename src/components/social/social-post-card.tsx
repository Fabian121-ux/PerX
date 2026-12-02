"use client";
import Link from "next/link";
import { useActionState, useCallback, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { ShareButton } from "@/components/feed/share-button";
import { SocialCommentSheet } from "@/components/social/social-comment-sheet";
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
  fullBody = false,
  flat = false,
}: {
  post: SocialPostView;
  viewerId?: string;
  onBlocked?: (authorId: string) => void;
  fullBody?: boolean;
  flat?: boolean;
}) {
  const [hidden, setHidden] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const commentTrigger = useRef<HTMLButtonElement | null>(null);
  const [commentSnapshot, setCommentSnapshot] = useState<{ postId: string; base: number; count: number } | null>(null);
  const commentCount = commentSnapshot?.postId === post.id && commentSnapshot.base === post.commentCount ? commentSnapshot.count : post.commentCount;
  const onCommentCount = useCallback((count: number) => setCommentSnapshot({ postId: post.id, base: post.commentCount, count }), [post.id, post.commentCount]);
  const [expandedBody, setExpandedBody] = useState(false);
  const preview = post.body.split("\n").slice(0, 7).join("\n");
  const shortened = Array.from(preview).slice(0, 420).join("").trimEnd();
  const canExpand = !fullBody && shortened !== post.body.trimEnd();
  const showPreview = canExpand && !expandedBody;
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
      className={`min-w-0 overflow-hidden px-3 pb-1 pt-3 sm:px-5 sm:pt-4 ${flat ? "border-b border-[color:var(--px-border)] bg-transparent" : "rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] shadow-sm"}`}
    >
      <header className="mb-2 flex min-w-0 items-center gap-3">
        <Link
          aria-label={`View ${post.author.name} profile`}
          className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
          href={`/u/${encodeURIComponent(post.author.username)}`}
          prefetch={false}
        >
          <Avatar name={post.author.name} src={post.author.imageUrl} size={40} />
        </Link>
        <div className="min-w-0">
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
      <Link href={path} prefetch={false} aria-label="Open post" className="block rounded-lg py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">
        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[color:var(--px-text)] [overflow-wrap:anywhere]">
          {showPreview ? `${shortened}…` : post.body}
        </p>
      </Link>
      {canExpand ? (
        <button type="button" aria-expanded={expandedBody} onClick={() => setExpandedBody((value) => !value)} className="inline-flex min-h-11 items-center rounded-lg text-sm font-semibold text-[color:var(--px-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">
          {expandedBody ? "Show less" : "Read more"}
        </button>
      ) : null}
      <div className="mt-1 flex min-h-8 flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--px-text-muted)]">
        <span data-testid="reaction-count" aria-live="polite">{engagement.count} reactions</span>
        {fullBody ? (
          <Link href={`${path}#comments`} prefetch={false} data-testid="comment-count" className="rounded px-1 py-2 hover:underline">{commentCount} comments</Link>
        ) : (
          <button type="button" aria-haspopup="dialog" onClick={(event) => { commentTrigger.current = event.currentTarget; setCommentsOpen(true); }} data-testid="comment-count" className="rounded px-1 py-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">{commentCount} comments</button>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-1 border-t border-[color:var(--px-border)]">
        {authenticated ? (
          <ReactionControls post={post} currentReaction={engagement.reaction} onCommitted={onReactionCommitted} />
        ) : (
          <Link
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
            aria-label="Sign in to react"
            href={socialSignInPath(post.id)}
          >
            <ReactionIcon kind="LIKE" />
            Sign in to react
          </Link>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-0.5">
          {!fullBody && authenticated ? (
            <button type="button" aria-haspopup="dialog" onClick={(event) => { commentTrigger.current = event.currentTarget; setCommentsOpen(true); }} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-primary-soft)] hover:text-[color:var(--px-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><MessageCircle aria-hidden size={16} />Comment</button>
          ) : (
            <Link className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]" href={authenticated ? `${path}#comments` : socialSignInPath(post.id)} prefetch={false}>
              <MessageCircle aria-hidden size={17} />{authenticated ? "Comment" : "Sign in to comment"}
            </Link>
          )}
          <ShareButton href={path} compact />
        </div>
      </div>
      {!fullBody ? <SocialCommentSheet open={commentsOpen} onOpenChange={setCommentsOpen} postId={post.id} viewerId={authenticated ? viewerId : undefined} onCount={onCommentCount} restoreFocus={() => commentTrigger.current?.focus()} /> : null}
    </article>
  );
}
function ReactionControls({
  post,
  currentReaction,
  onCommitted,
}: {
  post: SocialPostView;
  currentReaction: ReactionKind | null;
  onCommitted: (next: ReactionKind | null) => void;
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
        className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] disabled:opacity-60 ${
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
    <form action={submit} aria-busy={pending} className="min-w-0">
      <input type="hidden" name="postId" value={post.id} />
      <div className="flex flex-wrap items-center gap-1">
        {reactionButton(primary)}
        <button
          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] disabled:opacity-60"
          type="button"
          aria-expanded={expanded}
          aria-controls={`reaction-options-${post.id}`}
          disabled={pending}
          onClick={() => setExpanded((value) => !value)}
        >
          <span className="sr-only sm:not-sr-only">More reactions</span>
          <ChevronDown aria-hidden size={14} className={expanded ? "rotate-180" : ""} />
        </button>
        {pending ? <span role="status" className="inline-flex min-h-11 items-center text-xs text-[color:var(--px-text-muted)]"><Loader2 aria-hidden size={15} className="animate-spin motion-reduce:animate-none" /><span className="sr-only">Saving…</span></span> : null}
      </div>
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
