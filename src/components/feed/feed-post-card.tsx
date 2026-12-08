"use client";

import { Bookmark, Clock, Flag, MapPin, MessageCircleQuestion } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { FeedSaveButton } from "@/components/dashboard/feed-save-button";
import { ShareButton } from "@/components/feed/share-button";
import { Avatar } from "@/components/ui/avatar";
import type { HomeFeedPost, PublicFeedPost } from "@/lib/data/home-feed-view";
import { getCanonicalOpportunityPath } from "@/lib/data/opportunity-path";
import { recordFeedEvent } from "@/lib/feed/events";
import { getSafeAuthRedirect } from "@/lib/auth/redirects";
import { formatBudgetRange } from "@/lib/money";
import { trustBadgeClassName } from "@/lib/trust/engine";

/**
 * Posts above this index are assumed to be within the first viewport and are
 * loaded eagerly with fetch priority. Everything after is lazy, so a long feed
 * does not download media the viewer may never scroll to.
 */
const ABOVE_THE_FOLD_COUNT = 1;

type FeedPostCardProps = { position: number; flat?: boolean } & (
  | { audience: "public"; post: PublicFeedPost; onVisible?: never }
  | {
      audience?: "authenticated";
      post: HomeFeedPost;
      viewerId: string;
      onSaved?: (id: string, saved: boolean) => void;
      onVisible?: (post: HomeFeedPost, position: number) => void;
    }
);

export function FeedPostCard(props: FeedPostCardProps) {
  const { onVisible, position, post } = props;
  const detailHref = getCanonicalOpportunityPath(post.slug);
  const authorHref = post.authorUsername ? `/u/${post.authorUsername}` : null;
  const articleRef = useRef<HTMLElement | null>(null);
  const priority = position < ABOVE_THE_FOLD_COUNT;

  /**
   * Impression signal for Batch 8 ranking.
   *
   * Requires half the card to be visible so a post flicked past at speed is not
   * counted as seen. The observer disconnects after the first hit: an
   * impression is recorded once per post, and leaving it attached would run a
   * callback on every scroll for every card in a long feed.
   */
  useEffect(() => {
    if (!onVisible) return;
    const node = articleRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onVisible(post, position);
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [onVisible, position, post]);

  return (
    <article
      className={`flex min-w-0 flex-col overflow-hidden ${props.flat ? "border-b border-[color:var(--px-border)] bg-transparent" : "rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] shadow-sm"}`}
      data-post-id={post.id}
      ref={articleRef}
    >
      <header className="order-1 flex flex-wrap items-start justify-between gap-2 px-3 pb-3 pt-3 sm:px-5 sm:pt-4">
        <div className="flex min-w-0 items-center gap-3">
          {/*
            Every feed avatar is lazy. Only the composer avatar above it is
            eager, so a long scroll never fetches avatars the viewer has not
            reached.
          */}
          {authorHref ? (
            <Link
              aria-label={`View ${post.authorName} profile`}
              className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
              href={authorHref}
              prefetch={false}
            >
              <Avatar
                className="ring-1 ring-[color:var(--px-border)]"
                name={post.authorName}
                size={44}
                src={post.authorAvatarUrl}
              />
            </Link>
          ) : (
            <Avatar
              className="ring-1 ring-[color:var(--px-border)]"
              name={post.authorName}
              size={44}
              src={post.authorAvatarUrl}
            />
          )}
          <div className="min-w-0">
            {authorHref ? (
              <Link
                className="block truncate text-sm font-black text-[color:var(--px-text)] hover:text-[color:var(--px-primary-ink)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                href={authorHref}
                prefetch={false}
                onClick={() =>
                  recordFeedEvent({
                    name: "profile_open",
                    position,
                    postId: post.id,
                  })
                }
              >
                {post.authorName}
              </Link>
            ) : (
              <p className="truncate text-sm font-black text-[color:var(--px-text)]">
                {post.authorName}
              </p>
            )}
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[color:var(--px-text-muted)]">
              <PostedTime value={post.publishedAt} />
              <span aria-hidden>·</span>
              <span>{post.type === "PRODUCT" ? "Product listing" : post.type.replaceAll("_", " ")}</span>
              {post.type === "PRODUCT" && post.location ? (
                <>
                  <span aria-hidden>·</span>
                  <MapPin aria-hidden size={12} />
                  <span className="max-w-24 truncate">{post.location}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>
        <span
          aria-label={`${post.trust.shortLabel} trust level. ${post.trust.description}`}
          className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-black ${trustBadgeClassName(
            post.trust.level,
          )}`}
        >
          {post.trust.shortLabel}
        </span>
        {authorHref ? (
          <Link
            className="inline-flex min-h-10 shrink-0 items-center rounded-xl border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface)] px-3 text-xs font-black text-[color:var(--px-primary-ink)] hover:bg-[color:var(--px-primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
            href={authorHref}
                prefetch={false}
          >
            {post.type === "PRODUCT" ? "View seller" : "Connect"}
          </Link>
        ) : null}
      </header>

      <div className={`${post.type === "PRODUCT" ? "order-3 pt-4" : "order-2"} px-3 pb-3 sm:px-5`}>
        <Link
          className="group block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
          href={detailHref}
            prefetch={false}
          onClick={() =>
            recordFeedEvent({ name: "post_open", position, postId: post.id })
          }
        >
          <h3 className="break-words text-lg font-black leading-7 text-[color:var(--px-text)] transition group-hover:text-[color:var(--px-primary-ink)] sm:text-xl">
            {post.title}
          </h3>
          {/*
            `break-words` matters on narrow viewports: an unbroken URL or token
            in a summary is the usual cause of horizontal overflow at 320px.
          */}
          {post.type === "PRODUCT" ? (
            <p className="mt-2 text-2xl font-black tracking-tight text-[color:var(--px-primary-ink)]">
              {formatBudgetRange(post.budgetMinMinor, post.budgetMaxMinor, post.currency)}
            </p>
          ) : null}
          <p className={`mt-2 whitespace-pre-line break-words text-sm leading-6 text-[color:var(--px-text-muted)] ${post.type === "PRODUCT" ? "line-clamp-3" : ""}`}>
            {post.summary}
          </p>
        </Link>
      </div>

      {post.imageUrl ? (
        <Link
          aria-label={`Open ${post.title}`}
          /*
            The aspect ratio is declared on the container so the browser
            reserves the exact box before the image arrives. Without it every
            image load would shift the posts below it.
          */
          className={`relative block w-full overflow-hidden bg-[color:var(--px-muted)] focus:outline-none focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${post.type === "PRODUCT" ? "order-2 aspect-[4/5] max-h-[510px] sm:aspect-[16/10]" : "order-3 aspect-[16/9]"}`}
          href={detailHref}
            prefetch={false}
          onClick={() =>
            recordFeedEvent({ name: "post_open", position, postId: post.id })
          }
        >
          {post.type === "PRODUCT" ? (
            <span className="absolute left-3 top-3 z-10 rounded-full bg-[#111111]/90 px-3 py-1 text-[11px] font-bold text-white shadow-sm">Product</span>
          ) : null}
          <Image
            alt={post.imageAlt}
            className="object-cover transition duration-300 hover:scale-[1.015] motion-reduce:transform-none"
            fill
            loading={priority ? "eager" : "lazy"}
            priority={priority}
            /*
              The feed column is capped at 640px on desktop, so requesting a
              full-width source on a wide screen would download several times
              the pixels actually displayed.
            */
            sizes="(max-width: 640px) 100vw, 640px"
            src={post.imageUrl}
          />
        </Link>
      ) : null}

      <div className="order-4 grid gap-2 px-3 pb-3 pt-2 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[color:var(--px-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <MapPin aria-hidden size={14} />
              {post.remote
                ? "Remote supported"
                : (post.location ?? "Location not specified")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock aria-hidden size={14} />
              <PostedTime value={post.publishedAt} />
            </span>
          </div>
          <span className={`font-black text-[color:var(--px-primary-ink)] ${post.type === "PRODUCT" ? "sr-only" : ""}`}>
            {formatBudgetRange(
              post.budgetMinMinor,
              post.budgetMaxMinor,
              post.currency,
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1 border-t border-[color:var(--px-border)] pt-2">
          {/* Real actions only: no invented purchase or delivery integrations. */}
          {props.audience === "public" ? (
            <Link
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)]"
              href={`/sign-in?next=${encodeURIComponent(getSafeAuthRedirect(detailHref, "/"))}`}
            >
              <Bookmark aria-hidden size={18} />
              Sign in to save
            </Link>
          ) : (
            <FeedSaveButton
              initialSaved={props.post.viewerHasSaved}
              opportunityId={post.id}
              viewerId={props.viewerId}
              onSaved={(saved) => props.onSaved?.(post.id, saved)}
            />
          )}
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] hover:text-[color:var(--px-primary-ink)]"
            href={`${detailHref}#respond-to-listing`}
          >
            <MessageCircleQuestion aria-hidden size={17} />
            {post.type === "PRODUCT" ? "Enquire" : "Ask"}
          </Link>
          <ShareButton href={detailHref} />
          <Link className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] hover:text-[color:var(--px-error)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]" href={props.audience === "public" ? `/sign-in?next=${encodeURIComponent(`/app/reports/new?targetType=OPPORTUNITY&targetId=${post.id}`)}` : `/app/reports/new?targetType=OPPORTUNITY&targetId=${encodeURIComponent(post.id)}`}><Flag aria-hidden size={16} />Report</Link>
          <Link
            className="ml-auto inline-flex min-h-11 items-center rounded-xl bg-[color:var(--px-primary)] px-4 text-sm font-bold text-white transition hover:bg-[color:var(--px-primary-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
            href={detailHref}
            prefetch={false}
            onClick={() =>
              recordFeedEvent({ name: "post_open", position, postId: post.id })
            }
          >
            {post.type === "PRODUCT" ? "View item" : "View details"}
          </Link>
        </div>
      </div>
    </article>
  );
}

/**
 * Relative time, rendered from an ISO string.
 *
 * `dateTime` carries the machine-readable value so assistive technology and
 * crawlers get the exact timestamp rather than the rounded label.
 */
function PostedTime({ value }: { value: string | null }) {
  if (!value) return <span>recently</span>;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return <span>recently</span>;

  return <time dateTime={value}>{formatTimeAgo(date)}</time>;
}

export function formatTimeAgo(date: Date, now = new Date()) {
  const diffMs = now.getTime() - date.getTime();
  // A small negative skew between server and client clocks is normal.
  if (diffMs < 0) return "just now";

  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;

  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;

  return `${Math.floor(days / 30)}mo ago`;
}

