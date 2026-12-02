"use client";

import { useState } from "react";
import Link from "next/link";
import { Link2, MessageCircle, Reply } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";

import { SocialAuthorActions } from "@/components/social/social-author-actions";
import { SocialForm } from "@/components/social/social-form";
import { createCommentAction, deleteCommentAction, editCommentAction } from "@/features/social/actions";
import {
  COMMENT_MAX_LENGTH,
  socialPostPath,
  type SocialCommentView,
} from "@/lib/social/contracts";

/** Client-side removal instantly hides all visible comments from a newly
 * blocked member; server-side viewer-scoped queries enforce it on refresh. */
export function SocialCommentsList({
  comments,
  postId,
  viewerId,
  onReply,
  onChanged,
}: {
  comments: SocialCommentView[];
  postId: string;
  viewerId?: string;
  onReply?: (comment: SocialCommentView) => void;
  onChanged?: () => void;
}) {
  const [blockedAuthors, setBlockedAuthors] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const visibleComments = comments.filter((comment) => !blockedAuthors.has(comment.author.id));
  return (
    <div className="grid min-w-0 gap-2" aria-label="Community comments">
      {!visibleComments.length ? <div className="flex items-center gap-3 rounded-xl bg-[color:var(--px-surface-soft)] p-4 text-sm text-[color:var(--px-text-muted)]"><MessageCircle aria-hidden size={20} />No comments to show here.</div> : null}
      {visibleComments.map((comment) => {
          const ownComment = viewerId === comment.author.id;
          return (
            <article
              key={comment.id}
              id={`comment-${comment.id}`}
              data-comment-id={comment.id}
              className="flex min-w-0 scroll-mt-28 items-start gap-2.5 border-b border-[color:var(--px-border)] py-3 last:border-b-0"
            >
              <Link href={`/u/${encodeURIComponent(comment.author.username)}`} prefetch={false} aria-label={`View ${comment.author.name} profile`} className="mt-1 shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><Avatar name={comment.author.name} src={comment.author.imageUrl} size={36} className="text-xs" /></Link>
              <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1">
                <div className="min-w-0 flex-1">
                  <Link
                    className="block truncate text-sm font-bold text-[color:var(--px-text)] hover:text-[color:var(--px-primary)]"
                    href={`/u/${encodeURIComponent(comment.author.username)}`}
                  >
                    {comment.author.name}
                  </Link>
                  <time
                    className="text-xs text-[color:var(--px-text-muted)]"
                    dateTime={comment.createdAt}
                  >
                    {new Date(comment.createdAt).toLocaleDateString("en-GB", {
                      timeZone: "UTC",
                    })}
                  </time>
                </div>
                <Link
                  aria-label={`Link to comment by ${comment.author.name}`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--px-primary-ink)] hover:bg-[color:var(--px-muted)] focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                  href={`${socialPostPath(postId)}#comment-${encodeURIComponent(comment.id)}`}
                >
                  <Link2 aria-hidden size={17} />
                </Link>
                {viewerId && !ownComment ? (
                  <SocialAuthorActions
                    authorId={comment.author.id}
                    authorName={comment.author.name}
                    username={comment.author.username}
                    reportContent={{ kind: "COMMENT", id: comment.id }}
                    onBlocked={(authorId) => {
                      setBlockedAuthors((current) => new Set([...current, authorId]));
                      onChanged?.();
                    }}
                  />
                ) : null}
              </div>
              {comment.replyTo && !blockedAuthors.has(comment.replyTo.authorId) ? <p className="mb-1 flex items-center gap-1 text-xs text-[color:var(--px-text-muted)]"><Reply aria-hidden size={14} /> <span className="truncate">Reply to {comment.replyTo.authorName}</span></p> : null}
              <p className="rounded-xl bg-[color:var(--px-surface-soft)] px-3 py-2.5 whitespace-pre-wrap break-words text-sm leading-6 text-[color:var(--px-text)] [overflow-wrap:anywhere]">
                {comment.body}
              </p>
              {viewerId ? onReply ? (
                <button type="button" onClick={() => onReply(comment)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[color:var(--px-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><Reply aria-hidden size={15} />Reply</button>
              ) : (
                <details><summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-[color:var(--px-primary-ink)]">Reply</summary><SocialForm action={createCommentAction} fields={{ postId, parentCommentId: comment.id }} label="Post reply" inputLabel={`Reply to ${comment.author.name}`} maxLength={COMMENT_MAX_LENGTH} compact /></details>
              ) : null}
              {ownComment ? (
                <div className="mt-1 grid gap-2">
                  <details>
                    <summary className="min-h-11 cursor-pointer py-2 text-xs font-semibold text-[color:var(--px-text-muted)]">
                      Edit comment
                    </summary>
                    <SocialForm
                      action={editCommentAction}
                      fields={{ postId, commentId: comment.id }}
                      label="Save comment"
                      inputLabel="Comment text"
                      initialBody={comment.body}
                      maxLength={COMMENT_MAX_LENGTH}
                      compact
                      onCommitted={onChanged}
                    />
                  </details>
                  <details>
                    <summary className="min-h-11 cursor-pointer py-2 text-xs font-semibold text-[color:var(--px-error)]">Remove comment</summary>
                    <SocialForm action={deleteCommentAction} fields={{ postId, commentId: comment.id }} label="Delete comment" compact onCommitted={onChanged} />
                  </details>
                </div>
              ) : null}
              </div>
            </article>
          );
        })}
    </div>
  );
}
