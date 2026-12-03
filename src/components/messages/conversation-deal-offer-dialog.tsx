"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Handshake, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition, type CSSProperties } from "react";

import { useSoftwareKeyboard } from "@/components/layout/software-keyboard-provider";
import { Field, Input, Textarea } from "@/components/ui/form";
import {
  DEFAULT_CHAT_DEAL_DRAFT,
  clearChatDealDraft,
  hasChatDealDraft,
  readChatDealDraft,
  saveChatDealDraft,
  type ChatDealDraft,
} from "@/lib/messages/deal-draft";
import {
  submitConversationProposalAction,
  type ConversationProposalResult,
} from "@/features/proposals/actions";

export function ConversationDealOfferDialog({
  conversationId,
  currentUserId,
  currency,
  onOpenChange,
  onSubmitted,
  open,
  opportunityTitle,
  participantName,
}: {
  conversationId: string;
  currentUserId: string;
  currency: string;
  onOpenChange: (open: boolean) => void;
  onSubmitted: (
    event: Extract<ConversationProposalResult, { success: true }>["event"],
  ) => void;
  open: boolean;
  opportunityTitle: string;
  participantName: string;
}) {
  const keyboard = useSoftwareKeyboard();
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const reveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && contentRef.current?.contains(active) && active.matches("input, textarea")) {
          active.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        }
      });
    };
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", reveal);
    viewport?.addEventListener("scroll", reveal);
    window.addEventListener("resize", reveal);
    contentRef.current?.addEventListener("focusin", reveal);
    const node = contentRef.current;
    reveal();
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", reveal);
      viewport?.removeEventListener("scroll", reveal);
      window.removeEventListener("resize", reveal);
      node?.removeEventListener("focusin", reveal);
    };
  }, [open]);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<ChatDealDraft>({ ...DEFAULT_CHAT_DEAL_DRAFT });
  const [isPending, startTransition] = useTransition();
  const requestIdRef = useRef("");
  // Synchronous lock closes the gap before React paints the pending state.
  // The server also verifies the clientRequestId for idempotency.
  const submissionLockRef = useRef(false);

  useEffect(() => {
    // Defer browser-only session storage until hydration so SSR and client
    // start with identical default markup.
    const timer = window.setTimeout(() => {
      setDraft(readChatDealDraft(currentUserId, conversationId));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentUserId, conversationId]);

  const changeDraft = (field: keyof ChatDealDraft, value: string) => {
    const updated = { ...draft, [field]: value };
    setDraft(updated);
    saveChatDealDraft(currentUserId, conversationId, updated);
    // If a failed submit committed remotely but its response was lost, a
    // modified set of terms MUST NOT reuse the previous idempotency key.
    if (!submissionLockRef.current) requestIdRef.current = "";
  };

  const discardDraft = () => {
    if (submissionLockRef.current) return;
    clearChatDealDraft(currentUserId, conversationId);
    setDraft({ ...DEFAULT_CHAT_DEAL_DRAFT });
    requestIdRef.current = "";
    setError("");
  };

  const closeDialog = () => {
    setError("");
    onOpenChange(false);
  };

  return (
    <Dialog.Root
      onOpenChange={(nextOpen) => {
        if (!nextOpen && submissionLockRef.current) return;
        if (nextOpen) requestIdRef.current = crypto.randomUUID();
        else setError("");
        onOpenChange(nextOpen);
      }}
      open={open}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[color:var(--px-overlay)]" />
        <Dialog.Content ref={contentRef} data-testid="deal-terms-dialog" style={{ "--deal-keyboard-inset": `${keyboard.inset}px` } as CSSProperties} className="fixed inset-x-0 bottom-[var(--deal-keyboard-inset)] z-[91] max-h-[min(92dvh,calc(100dvh_-_var(--deal-keyboard-inset)_-_8px))] overflow-y-auto overscroll-contain scroll-py-4 rounded-t-[24px] border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--px-shadow-strong)] focus:outline-none sm:left-1/2 sm:right-auto sm:top-1/2 sm:bottom-auto sm:max-h-[90dvh] sm:w-[min(38rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[24px] sm:p-5">
          <div aria-hidden className="mx-auto mb-3 h-1 w-9 rounded-full bg-[color:var(--px-border-strong)] sm:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]">
                <Handshake aria-hidden size={20} />
              </span>
              <div className="min-w-0">
                <Dialog.Title className="text-xl font-black text-[color:var(--px-text)]">
                  Make a Deal
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-sm leading-6 text-[color:var(--px-text-muted)]">
                  {opportunityTitle} · {participantName}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                aria-label="Close Make a Deal"
                disabled={isPending}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                type="button"
              >
                <X aria-hidden size={19} />
              </button>
            </Dialog.Close>
          </div>

          <form
            className="mt-3 grid gap-3"
            onSubmit={(submitEvent) => {
              submitEvent.preventDefault();
              if (isPending || submissionLockRef.current) return;
              submissionLockRef.current = true;
              const form = new FormData(submitEvent.currentTarget);
              setError("");
              startTransition(async () => {
                let result: ConversationProposalResult;
                try {
                  const clientRequestId =
                    requestIdRef.current || crypto.randomUUID();
                  requestIdRef.current = clientRequestId;
                  result = await submitConversationProposalAction({
                    amount: String(form.get("amount") ?? ""),
                    clientRequestId,
                    conversationId,
                    deliveryDays: Number(form.get("deliveryDays")),
                    description: String(form.get("description") ?? ""),
                    revisions: Number(form.get("revisions")),
                  });
                } catch {
                  result = {
                    error: "Unable to submit this proposal. Please try again.",
                  };
                }
                submissionLockRef.current = false;
                if ("error" in result) {
                  setError(result.error);
                  return;
                }
                // A newly opened proposal must get a fresh idempotency key;
                // retries of a failed submission keep the same key.
                requestIdRef.current = "";
                clearChatDealDraft(currentUserId, conversationId);
                setDraft({ ...DEFAULT_CHAT_DEAL_DRAFT });
                onSubmitted(result.event);
                closeDialog();
              });
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
              <Field label={`Agreement amount (${currency})`}>
                <Input
                  autoComplete="off"
                  disabled={isPending}
                  value={draft.amount}
                  onChange={(event) => changeDraft("amount", event.target.value)}
                  inputMode="decimal"
                  maxLength={24}
                  name="amount"
                  placeholder="0.00"
                  required
                />
              </Field>
              </div>
              <Field label="Delivery days">
                <Input
                  value={draft.deliveryDays}
                  onChange={(event) => changeDraft("deliveryDays", event.target.value)}
                  disabled={isPending}
                  inputMode="numeric"
                  max="365"
                  min="1"
                  name="deliveryDays"
                  required
                  type="number"
                />
              </Field>
              <Field label="Included revisions">
                <Input
                  value={draft.revisions}
                  onChange={(event) => changeDraft("revisions", event.target.value)}
                  disabled={isPending}
                  inputMode="numeric"
                  max="12"
                  min="0"
                  name="revisions"
                  required
                  type="number"
                />
              </Field>
            </div>
            <Field
              hint="What will be delivered, and how will it be accepted?"
              label="Proposal terms"
            >
              <Textarea
                value={draft.description}
                onChange={(event) => changeDraft("description", event.target.value)}
                disabled={isPending}
                maxLength={2000}
                minLength={40}
                name="description"
                required
                rows={4}
                className="scroll-m-4 text-base"
                placeholder="Describe the work and expected result…"
              />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--px-text-muted)]">
              <p role="status">
                {hasChatDealDraft(draft)
                  ? "Draft saved in this tab · not submitted"
                  : "Not submitted"}
              </p>
              {hasChatDealDraft(draft) ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={discardDraft}
                  className="min-h-10 rounded-lg border border-[color:var(--px-border-strong)] px-3 font-bold text-[color:var(--px-text)] hover:bg-[color:var(--px-muted)] disabled:opacity-50"
                >
                  Discard draft
                </button>
              ) : null}
            </div>
            <div className="text-xs leading-5 text-[color:var(--px-text-muted)]">
              Submitting locks this version. A Deal starts only when the other participant accepts it. Payments are unavailable; no funds are held.
            </div>
            {error ? (
              <p
                className="text-sm font-semibold text-[color:var(--px-error)]"
                role="alert"
              >
                {error}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2 border-t border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-1 py-3 sm:flex-row sm:justify-end">
              <Dialog.Close asChild>
                <button
                  className="min-h-11 rounded-xl border border-[color:var(--px-border)] px-3 text-sm font-black text-[color:var(--px-text)] hover:bg-[color:var(--px-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                  type="button"
                  disabled={isPending}
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[color:var(--px-gold)] px-5 text-sm font-black text-[#171717] hover:bg-[color:var(--px-gold-bright)] disabled:cursor-wait disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                disabled={isPending}
                type="submit"
              >
                {isPending ? (
                  <Loader2 aria-hidden className="motion-safe:animate-spin" size={17} />
                ) : (
                  <Handshake aria-hidden size={17} />
                )}
                {isPending ? "Submitting..." : "Submit proposal"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
