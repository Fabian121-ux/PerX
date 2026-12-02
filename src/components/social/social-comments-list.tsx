"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useState } from "react";
import Link from "next/link";
import { Ellipsis, MessageCircle, Pencil, Reply, Trash2 } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { SocialAuthorActions } from "@/components/social/social-author-actions";
import { SocialForm } from "@/components/social/social-form";
import { deleteCommentAction, editCommentAction } from "@/features/social/actions";
import { COMMENT_MAX_LENGTH, type SocialCommentView } from "@/lib/social/contracts";

/** All comment actions stay in the drawer. Server actions still check ownership. */
export function SocialCommentsList({ comments, postId, viewerId, onReply, onChanged }: {
  comments: SocialCommentView[];
  postId: string;
  viewerId?: string;
  onReply?: (comment: SocialCommentView) => void;
  onChanged?: () => void;
}) {
  const [blockedAuthors, setBlockedAuthors] = useState<ReadonlySet<string>>(() => new Set());
  const visibleComments = comments.filter((comment) => !blockedAuthors.has(comment.author.id));

  return (
    <div className="grid min-w-0" aria-label="Community comments">
      {!visibleComments.length ? <div className="flex items-center gap-3 py-5 text-sm text-[color:var(--px-text-muted)]"><MessageCircle aria-hidden size={20} />No comments to show here.</div> : null}
      {visibleComments.map((comment) => (
        <CommentRow
          key={comment.id}
          comment={comment}
          postId={postId}
          viewerId={viewerId}
          onReply={onReply}
          onChanged={onChanged}
          parentBlocked={Boolean(comment.replyTo && blockedAuthors.has(comment.replyTo.authorId))}
          onBlocked={(authorId) => {
            setBlockedAuthors((current) => new Set([...current, authorId]));
            onChanged?.();
          }}
        />
      ))}
    </div>
  );
}

function CommentRow({ comment, postId, viewerId, onReply, onChanged, parentBlocked, onBlocked }: {
  comment: SocialCommentView;
  postId: string;
  viewerId?: string;
  onReply?: (comment: SocialCommentView) => void;
  onChanged?: () => void;
  parentBlocked: boolean;
  onBlocked: (authorId: string) => void;
}) {
  const ownComment = Boolean(viewerId && viewerId === comment.author.id);
  const [mode, setMode] = useState<"idle" | "edit" | "delete">("idle");
  const [pending, setPending] = useState(false);
  const profileHref = `/u/${encodeURIComponent(comment.author.username)}`;
  const committed = () => { setMode("idle"); onChanged?.(); };
  return (
    <article id={`comment-${comment.id}`} data-comment-id={comment.id} className="flex min-w-0 items-start gap-2.5 border-b border-[color:var(--px-border)] py-2 last:border-b-0">
      <Link href={profileHref} prefetch={false} aria-label={`View ${comment.author.name} profile`} className="mt-1 shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">
        <Avatar name={comment.author.name} src={comment.author.imageUrl} size={34} className="text-xs" />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1">
          <div className="min-w-0 flex-1">
            <Link href={profileHref} prefetch={false} className="block truncate text-sm font-semibold text-[color:var(--px-text)] hover:text-[color:var(--px-primary)]">{comment.author.name}</Link>
            <time dateTime={comment.createdAt} className="block text-xs text-[color:var(--px-text-muted)]">
              {new Date(comment.createdAt).toLocaleDateString("en-GB", { timeZone: "UTC" })}
            </time>
          </div>
          {ownComment ? (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button type="button" disabled={pending} aria-label={`Comment options for ${comment.author.name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">
                  <Ellipsis aria-hidden size={20} />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={12} className="z-[110] min-w-40 rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-1 text-sm shadow-lg">
                  <DropdownMenu.Item onSelect={() => setMode("edit")} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 font-medium text-[color:var(--px-text)] outline-none data-[highlighted]:bg-[color:var(--px-muted)]"><Pencil aria-hidden size={16} />Edit comment</DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setMode("delete")} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 font-medium text-[color:var(--px-error)] outline-none data-[highlighted]:bg-[color:var(--px-muted)]"><Trash2 aria-hidden size={16} />Delete comment</DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          ) : viewerId ? (
            <SocialAuthorActions authorId={comment.author.id} authorName={comment.author.name} username={comment.author.username} reportContent={{ kind: "COMMENT", id: comment.id }} onBlocked={onBlocked} />
          ) : null}
        </div>
        {comment.replyTo && !parentBlocked ? <p className="mb-1 flex items-center gap-1 text-xs text-[color:var(--px-text-muted)]"><Reply aria-hidden size={13} /><span className="truncate">Reply to {comment.replyTo.authorName}</span></p> : null}
        {mode === "edit" ? (
          <div className="mt-1 min-w-0">
            <SocialForm action={editCommentAction} fields={{ postId, commentId: comment.id }} label="Save comment" inputLabel="Comment text" initialBody={comment.body} maxLength={COMMENT_MAX_LENGTH} compact inlineComposer onCommitted={committed} onPendingChange={setPending} />
            <button type="button" disabled={pending} onClick={() => setMode("idle")} className="min-h-11 text-xs font-medium text-[color:var(--px-text-muted)]">Cancel edit</button>
          </div>
        ) : (
          <>
            <p className="whitespace-pre-wrap break-words text-sm leading-5 text-[color:var(--px-text)] [overflow-wrap:anywhere]">{comment.body}</p>
            {mode === "delete" ? (
              <div className="mt-2 rounded-lg border border-[color:var(--px-border)] p-2">
                <p className="text-xs text-[color:var(--px-text-muted)]">Delete this comment? This cannot be undone.</p>
                <SocialForm action={deleteCommentAction} fields={{ postId, commentId: comment.id }} label="Delete comment" compact onCommitted={committed} onPendingChange={setPending} />
                <button type="button" disabled={pending} onClick={() => setMode("idle")} className="min-h-11 text-xs font-medium text-[color:var(--px-text-muted)]">Cancel</button>
              </div>
            ) : viewerId && onReply ? (
              <button type="button" onClick={() => onReply(comment)} className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-[color:var(--px-text-muted)] hover:text-[color:var(--px-primary-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">Reply</button>
            ) : null}
          </>
        )}
      </div>
    </article>
  );
}
