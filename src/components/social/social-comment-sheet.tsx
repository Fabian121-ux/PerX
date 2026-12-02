"use client";

import * as Dialog from "@radix-ui/react-dialog";
import styles from "./social-comment-sheet.module.css";
import { Loader2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { SocialCommentsList } from "@/components/social/social-comments-list";
import { SocialForm } from "@/components/social/social-form";
import { createCommentAction } from "@/features/social/actions";
import { COMMENT_MAX_LENGTH, socialSignInPath, type SocialCommentView } from "@/lib/social/contracts";

type CommentPage = { comments: SocialCommentView[]; nextCursor: string | null; count: number };

export function SocialCommentSheet({ open, onOpenChange, postId, viewerId, onCount, restoreFocus }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  postId: string;
  viewerId?: string;
  onCount: (count: number) => void;
  restoreFocus: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const gesture = useRef<{ id: number; y: number; started: number } | null>(null);
  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (pending || !event.isPrimary || event.button !== 0 || (event.target as HTMLElement).closest("button, a")) return;
    gesture.current = { id: event.pointerId, y: event.clientY, started: performance.now() };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    setDragOffset(Math.max(0, event.clientY - start.y));
  }
  function finishDrag(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    const distance = Math.max(0, event.clientY - start.y);
    const elapsed = Math.max(1, performance.now() - start.started);
    gesture.current = null;
    setDragOffset(0);
    if (!cancelled && !pending && (distance >= 100 || (distance >= 48 && distance / elapsed > .5))) onOpenChange(false);
  }
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (next || !pending) { gesture.current = null; setDragOffset(0); onOpenChange(next); } }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/45" />
        <Dialog.Content
          className={`${styles.sheet} fixed inset-x-0 bottom-0 z-[101] mx-auto flex h-[min(82dvh,720px)] max-h-[calc(100dvh-env(safe-area-inset-top))] w-full max-w-[640px] flex-col overflow-hidden rounded-t-[24px] border border-[color:var(--px-border)] bg-[color:var(--px-surface)] shadow-xl focus:outline-none`}
          style={dragOffset ? { translate: `0 ${dragOffset}px` } : undefined}
          onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }}
        >
          <div data-testid="comment-sheet-drag-handle" className="shrink-0 touch-none select-none border-b border-[color:var(--px-border)] px-3 pt-1 cursor-grab active:cursor-grabbing" onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={finishDragEvent => finishDrag(finishDragEvent)} onPointerCancel={event => finishDrag(event, true)} onLostPointerCapture={event => finishDrag(event, true)}>
            <div aria-hidden className="mx-auto flex h-5 w-20 items-center justify-center"><span className="h-1 w-10 rounded-full bg-[color:var(--px-border-strong)]" /></div>
            <div className="flex items-center justify-between">
              <Dialog.Title className="text-base font-bold text-[color:var(--px-text)]">Comments</Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" disabled={pending} aria-label="Close comments" className="grid h-11 w-11 place-items-center rounded-full text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><X aria-hidden size={18} /></button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="sr-only">Read comments and reply without leaving the feed. Swipe down on the header or use Close comments to dismiss.</Dialog.Description>
          </div>
          <CommentSheetBody key={postId} postId={postId} viewerId={viewerId} onCount={onCount} onPendingChange={setPending} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CommentSheetBody({ postId, viewerId, onCount, onPendingChange }: {
  postId: string;
  viewerId?: string;
  onCount: (count: number) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const [comments, setComments] = useState<SocialCommentView[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [failedCursor, setFailedCursor] = useState<string | null>(null);
  const [reply, setReply] = useState<SocialCommentView | null>(null);
  const [sending, setSending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const onCountRef = useRef(onCount);
  useEffect(() => { onCountRef.current = onCount; }, [onCount]);

  const load = useCallback(async (next: string | null = null) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    try {
      const params = new URLSearchParams({ postId });
      if (next) params.set("cursor", next);
      const response = await fetch(`/api/social-comments?${params}`, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Unavailable");
      const data = await response.json() as CommentPage;
      if (!Array.isArray(data.comments) || typeof data.count !== "number") throw new Error("Invalid response");
      if (controller.signal.aborted) return;
      setComments((current) => {
        if (!next) return data.comments;
        const seen = new Set(current.map((comment) => comment.id));
        return [...current, ...data.comments.filter((comment) => !seen.has(comment.id) && seen.add(comment.id))];
      });
      setCursor(data.nextCursor);
      onCountRef.current(data.count);
      setStatus("ready");
    } catch {
      if (controller.signal.aborted) return;
      setFailedCursor(next);
      setStatus("error");
    }
  }, [postId]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void load(); });
    return () => { active = false; request.current?.abort(); };
  }, [load]);

  const onChanged = useCallback(() => { void load(); }, [load]);
  const onSent = useCallback(() => {
    setReply(null);
    list.current?.scrollTo?.({ top: 0 });
    void load();
  }, [load]);
  const onSending = useCallback((pending: boolean) => {
    setSending(pending);
    onPendingChange(pending);
  }, [onPendingChange]);

  return (
    <>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5" aria-busy={status === "loading"}>
        {comments.length || status === "ready" ? (
          <SocialCommentsList comments={comments} postId={postId} viewerId={viewerId} onChanged={onChanged} onReply={(comment) => {
            if (sending) return;
            setReply(comment);
            composer.current?.querySelector("textarea")?.focus();
          }} />
        ) : null}
        {status === "loading" ? <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-[color:var(--px-text-muted)]"><Loader2 aria-hidden size={17} className="animate-spin motion-reduce:animate-none" />Loading comments…</p> : null}
        {status === "error" ? <div role="alert" className="grid justify-items-center gap-2 py-4 text-sm text-[color:var(--px-text-muted)]">Couldn’t load comments.<button type="button" onClick={() => void load(failedCursor)} className="min-h-11 rounded-lg px-4 font-semibold text-[color:var(--px-primary-ink)]">Try again</button></div> : null}
        {status === "ready" && cursor ? <button type="button" onClick={() => void load(cursor)} className="my-2 min-h-11 w-full rounded-lg text-sm font-semibold text-[color:var(--px-primary-ink)]">Load older comments</button> : null}
      </div>
      <div ref={composer} className="shrink-0 border-t border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-3 pt-1.5 pb-[calc(.5rem+env(safe-area-inset-bottom))] sm:px-5">
        {viewerId ? (
          <>
            {reply ? <div className="flex min-h-9 items-center justify-between gap-2 text-xs text-[color:var(--px-text-muted)]"><span className="truncate">Replying to <strong>{reply.author.name}</strong></span><button type="button" disabled={sending} className="min-h-9 shrink-0 px-2 font-semibold text-[color:var(--px-primary-ink)]" onClick={() => setReply(null)}>Cancel reply</button></div> : null}
            <SocialForm action={createCommentAction} fields={{ postId, ...(reply ? { parentCommentId: reply.id } : {}) }} label={reply ? "Post reply" : "Post comment"} inputLabel={reply ? "Your reply" : "Your comment"} placeholder={reply ? "Write a reply…" : "Add a comment…"} maxLength={COMMENT_MAX_LENGTH} compact inlineComposer draftKey={`ptahx:comment-draft:${viewerId}:${postId}`} onCommitted={onSent} onPendingChange={onSending} />
          </>
        ) : <Link href={socialSignInPath(postId)} className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--px-primary-ink)]">Sign in to join the conversation</Link>}
      </div>
    </>
  );
}
