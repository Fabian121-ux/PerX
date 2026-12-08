"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { ShareButton } from "@/components/feed/share-button";
import { SocialCommentSheet } from "@/components/social/social-comment-sheet";
import { SocialAuthorActions } from "@/components/social/social-author-actions";
import { MessageCircle, ThumbsUp } from "lucide-react";
import { setPostReactionAction } from "@/features/social/actions";
import {
  socialPostPath,
  socialSignInPath,
  type ReactionKind,
  type SocialPostView,
} from "@/lib/social/contracts";

function ReactionIcon({ active = false }: { active?: boolean }) {
  return <ThumbsUp aria-hidden="true" size={17} strokeWidth={active ? 2.75 : 2} fill={active ? "currentColor" : "none"} />;
}

type SocialPostCardProps = {
  post: SocialPostView;
  viewerId?: string;
  onBlocked?: (authorId: string) => void;
  fullBody?: boolean;
  flat?: boolean;
};

export function SocialPostCard(props: SocialPostCardProps) {
  return <SocialPostCardBody key={JSON.stringify([props.post.id, props.viewerId, "viewerReaction" in props.post])} {...props} />;
}

function SocialPostCardBody({
  post,
  viewerId,
  onBlocked,
  fullBody = false,
  flat = false,
}: SocialPostCardProps) {
  const [hidden, setHidden] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const commentTrigger = useRef<HTMLButtonElement | null>(null);
  const commentButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!fullBody) return;
    const openFromHash = () => {
      if (window.location.hash === "#comments" || window.location.hash.startsWith("#comment-")) {
        window.requestAnimationFrame(() => setCommentsOpen(true));
      }
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, [fullBody]);
  const [commentSnapshot, setCommentSnapshot] = useState<{ postId: string; base: number; count: number } | null>(null);
  const commentCount = commentSnapshot?.postId === post.id && commentSnapshot.base === post.commentCount ? commentSnapshot.count : post.commentCount;
  const onCommentCount = useCallback((count: number) => setCommentSnapshot({ postId: post.id, base: post.commentCount, count }), [post.id, post.commentCount]);
  const [expandedBody, setExpandedBody] = useState(false);
  const preview = post.body.split("\n").slice(0, 7).join("\n");
  const shortened = Array.from(preview).slice(0, 420).join("").trimEnd();
  const canExpand = !fullBody && shortened !== post.body.trimEnd();
  const showPreview = canExpand && !expandedBody;
  const { reaction, count, burst, error, toggle } = useOptimisticReaction(post, viewerId);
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
        <span data-testid="reaction-count" aria-live="polite">{count} {count === 1 ? "like" : "likes"}</span>
        <button type="button" aria-haspopup="dialog" onClick={(event) => { commentTrigger.current = event.currentTarget; setCommentsOpen(true); }} data-testid="comment-count" className="rounded px-1 py-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">{commentCount} comments</button>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-1 border-t border-[color:var(--px-border)]">
        {authenticated ? (
          <ReactionControls liked={reaction !== null} burst={burst} error={error} onToggle={toggle} />
        ) : (
          <Link
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
            aria-label="Sign in to like"
            href={socialSignInPath(post.id)}
          >
            <ReactionIcon />
            Sign in to like
          </Link>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-0.5">
          <button ref={commentButton} type="button" aria-haspopup="dialog" onClick={(event) => { commentTrigger.current = event.currentTarget; setCommentsOpen(true); }} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-primary-soft)] hover:text-[color:var(--px-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><MessageCircle aria-hidden size={16} />Comment</button>
          <ShareButton href={path} compact />
        </div>
      </div>
      <SocialCommentSheet open={commentsOpen} onOpenChange={setCommentsOpen} postId={post.id} viewerId={authenticated ? viewerId : undefined} onCount={onCommentCount} restoreFocus={() => (commentTrigger.current ?? commentButton.current)?.focus()} />
    </article>
  );
}
// Keep urgent interaction state separate from the server mutation. Only one
// request is in flight per card; rapid taps coalesce to the latest desired state.
function useOptimisticReaction(post: SocialPostView, viewerId?: string) {
  const serverReaction = post.viewerReaction ?? null;
  const serverCount = post.reactionCount;
  const [overlay, setOverlay] = useState<{
    baseReaction: ReactionKind | null;
    baseCount: number;
    reaction: ReactionKind | null;
    pending: boolean;
  } | null>(null);
  const [burst, setBurst] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ reaction: serverReaction, count: serverCount });
  useEffect(() => { latest.current = { reaction: serverReaction, count: serverCount }; }, [serverReaction, serverCount]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const flight = useRef<{ desired: ReactionKind | null; saved: ReactionKind | null } | null>(null);
  const valid = overlay && (overlay.pending ||
    (overlay.baseReaction === serverReaction && overlay.baseCount === serverCount));
  const reaction = valid ? overlay.reaction : serverReaction;
  const count = Math.max(0, serverCount + Number(reaction !== null) - Number(serverReaction !== null));

  function toggle() {
    const active = flight.current;
    const current = active ? active.desired : reaction;
    const desired = current === null ? "LIKE" : null;
    setError(null);
    if (desired) setBurst(value => value + 1);
    else setBurst(0);
    setOverlay({ baseReaction: serverReaction, baseCount: serverCount, reaction: desired, pending: true });
    if (active) {
      active.desired = desired;
      return;
    }
    const task: { desired: ReactionKind | null; saved: ReactionKind | null } = { desired, saved: current };
    flight.current = task;
    void sync(task);
  }

  async function sync(task: { desired: ReactionKind | null; saved: ReactionKind | null }) {
    try {
      while (mounted.current && task.desired !== task.saved) {
        const target = task.desired;
        const form = new FormData();
        form.set("postId", post.id);
        form.set("kind", target ?? "");
        if (viewerId) form.set("expectedViewer", viewerId);
        const result = await setPostReactionAction({ status: "idle" }, form);
        if (!mounted.current) return;
        if (result.status !== "success") {
          const base = latest.current;
          setOverlay({ baseReaction: base.reaction, baseCount: base.count, reaction: task.saved, pending: false });
          setBurst(0);
          setError(result.message || "Couldn't save your like. Try again.");
          return;
        }
        task.saved = target;
      }
      if (mounted.current) {
        const base = latest.current;
        setOverlay({ baseReaction: base.reaction, baseCount: base.count, reaction: task.saved, pending: false });
      }
    } catch {
      if (mounted.current) {
        const base = latest.current;
        setOverlay({ baseReaction: base.reaction, baseCount: base.count, reaction: task.saved, pending: false });
        setBurst(0);
        setError("Couldn't save your like. Try again.");
      }
    } finally {
      flight.current = null;
    }
  }

  return { reaction, count, burst, error, toggle };
}

function ReactionControls({
  liked,
  burst,
  error,
  onToggle,
}: {
  liked: boolean;
  burst: number;
  error: string | null;
  onToggle: () => void;
}) {
  return (
    <div className="min-w-0">
      <button
        className={`relative inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${liked ? "bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]" : "text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)]"}`}
        type="button" aria-pressed={liked}
        aria-label="Like" title={liked ? "Remove like" : "Like"} onClick={onToggle}
      >
        <span key={burst} className={liked && burst ? "relative inline-flex ptahx-like-pop" : "relative inline-flex"}>
          <ReactionIcon active={liked} />
          {liked && burst > 0 ? <span aria-hidden="true" className="pointer-events-none absolute -top-1 left-0 text-[color:var(--px-primary-ink)] ptahx-like-spark">✦</span> : null}
        </span>
        Like
      </button>
      {error ? <p role="alert" className="mt-1 text-xs text-[color:var(--px-error)]">{error}</p> : null}
    </div>
  );
}
