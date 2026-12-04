"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Handshake, Loader2, LockKeyhole, ScrollText, ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import type { WorkspaceConversation } from "@/components/messages/message-workspace";
import { getChatDealListingsAction, linkChatDealListingAction, type ChatDealListing } from "@/features/proposals/conversation-listings";

/**
 * Deal room is a view of the existing immutable proposal and Deal events,
 * not a second unsynced chat or a payment wallet.
 */
export function ChatDealRoom({
  conversation,
  onCreateTerms,
  onRequestListing,
  onLinkedListing,
  onOpenChange,
  open,
}: {
  conversation: WorkspaceConversation;
  onCreateTerms: () => void;
  onRequestListing?: () => void;
  onLinkedListing?: (listing: ChatDealListing) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [listings, setListings] = useState<ChatDealListing[]>([]);
  const [listingsLoading, setListingsLoading] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [listingsError, setListingsError] = useState("");
  const linkPending = useRef(false);
  const [reload, setReload] = useState(0);
  const hasDeal = Boolean(conversation.deal);
  const hasOffer = Boolean(conversation.dealOffer);
  const canLink = Boolean(onLinkedListing);
  const permissionDenied = listingsError === "Your account cannot create Deal proposals.";

  useEffect(() => {
    if (!open || hasDeal || hasOffer || !canLink) return;
    let cancelled = false;
    // Reload on each opening: publication and moderation status may change.
    // No cached eligibility is treated as authorization for linking.
    void (async () => {
      setListings([]);
      setListingsError("");
      setListingsLoading(true);
      try {
        const result = await getChatDealListingsAction(conversation.id);
        if (cancelled) return;
        if ("error" in result) setListingsError(result.error);
        else setListings(result.listings);
      } catch {
        if (!cancelled) setListingsError("Could not load available listings.");
      } finally {
        if (!cancelled) setListingsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, conversation.id, hasDeal, hasOffer, canLink, reload]);

  const chooseListing = async (listing: ChatDealListing) => {
    if (linkPending.current) return;
    linkPending.current = true;
    setLinkingId(listing.id);
    setListingsError("");
    try {
      const result = await linkChatDealListingAction({
        conversationId: conversation.id,
        opportunityId: listing.id,
      });
      if ("error" in result) {
        setListingsError(result.error);
        return;
      }
      onLinkedListing?.(result.listing);
    } catch {
      setListingsError("Unable to link this listing. Try again.");
    } finally {
      linkPending.current = false;
      setLinkingId(null);
    }
  };

  const records = (conversation.events ?? []).filter((e) =>
    e.type.startsWith("PROPOSAL_") || e.type.startsWith("DEAL_") || e.type === "MILESTONE_SUBMITTED" || e.type === "MILESTONE_APPROVED" || e.type === "SIMULATED_RELEASE_RECORDED",
  ).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id)).slice(0, 6);
  return (
    <Dialog.Root onOpenChange={onOpenChange} open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/60" />
        <Dialog.Content
          aria-label="Deal room"
          className="fixed inset-x-0 bottom-0 z-[91] max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[28px] border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface)] px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 text-[color:var(--px-text)] shadow-2xl outline-none sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:w-[min(34rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[28px] sm:p-6"
        >
          <div aria-hidden className="mx-auto mb-3 h-1 w-9 rounded-full bg-[color:var(--px-border-strong)] sm:hidden" />
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-[#80550b] dark:bg-amber-500/20 dark:text-amber-200">
              <LockKeyhole aria-hidden size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-lg font-bold">Deal room</Dialog.Title>
              <Dialog.Description className="truncate text-sm text-[color:var(--px-text-muted)]">
                With {conversation.participantName}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button aria-label="Close Deal room" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--px-text)] hover:bg-[color:var(--px-muted)] focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]" type="button">
                <X aria-hidden size={19} />
              </button>
            </Dialog.Close>
          </div>

          {conversation.deal ? (
            <div className="mt-4 rounded-2xl border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface-soft)] p-4">
              <p className="text-xs font-black uppercase tracking-wider text-[color:var(--px-text-muted)]">Existing agreement</p>
              <h3 className="mt-1 font-black">{conversation.deal.title}</h3>
              <p className="mt-1 text-sm font-semibold text-[color:var(--px-text)]">
                {conversation.deal.status.replaceAll("_", " ")} · recorded agreement only
              </p>
              {conversation.dealHref ? (
                <Link className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[color:var(--px-primary)] px-4 text-sm font-black text-white" href={conversation.dealHref} onClick={() => onOpenChange(false)}>
                  <Handshake aria-hidden size={18} /> Open agreement <ArrowUpRight aria-hidden size={16} />
                </Link>
              ) : null}
            </div>
          ) : null}

          {conversation.dealOffer ? (
            <button
              className="mt-4 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-[color:var(--px-primary)] p-4 text-left text-sm font-black text-white transition hover:bg-[color:var(--px-primary-strong)]"
              onClick={onCreateTerms}
              type="button"
            >
              <span className="flex items-center gap-2"><ScrollText aria-hidden size={19} /> Create proposal</span>
              <ArrowUpRight aria-hidden size={18} />
            </button>
          ) : !conversation.deal ? (
            <div className="mt-4 rounded-2xl border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface-soft)] p-4">
              <h3 className="text-sm font-black text-[color:var(--px-text)]">Choose a listing</h3>
              <p className="mt-2 text-sm leading-6 text-[color:var(--px-text-muted)]">
                Select an approved listing from {conversation.participantName} to start.
              </p>
              {onLinkedListing ? (
                <div className="mt-3" aria-label="Eligible listings">
                  {listingsLoading ? (
                    <p className="flex items-center gap-2 py-2 text-sm text-[color:var(--px-text-muted)]" role="status"><Loader2 aria-hidden className="motion-safe:animate-spin" size={16} /> Finding approved listings…</p>
                  ) : listings.length ? (
                    <div className="grid gap-2">
                      
                      {listings.map((listing) => (
                        <button
                          key={listing.id}
                          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface)] px-3 text-left text-sm font-bold text-[color:var(--px-primary-ink)] hover:bg-[color:var(--px-muted)] disabled:opacity-60"
                          disabled={linkingId !== null}
                          onClick={() => void chooseListing(listing)}
                          type="button"
                        >
                          <span className="min-w-0 flex-1 break-words">{listing.title} <span className="text-xs font-medium text-[color:var(--px-text-muted)]">({listing.currency})</span></span>
                          <span className="shrink-0">{linkingId === listing.id ? "Linking…" : "Select"}</span>
                        </button>
                      ))}
                    </div>
                  ) : !listingsError ? (
                    <p className="text-sm text-[color:var(--px-text-muted)]">No approved listings yet. Ask this member to share one.</p>
                  ) : null}
                  {listingsError ? (
                    <div className="rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-3">
                      <p role="alert" className="text-sm font-semibold text-[color:var(--px-error)]">{listingsError}</p>
                      {permissionDenied ? <p className="mt-1 text-xs leading-5 text-[color:var(--px-text-muted)]">Proposal access is restricted for this account. Contact support if you think this is an error.</p> : (
                        <button className="mt-2 min-h-11 text-sm font-semibold text-[color:var(--px-primary-ink)] underline underline-offset-4" type="button" disabled={linkingId !== null} onClick={() => setReload((value) => value + 1)}>Try again</button>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {!permissionDenied && !listingsLoading && !listingsError && !listings.length ? (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
                {onRequestListing ? (
                  <button
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[color:var(--px-primary)] px-4 text-sm font-black text-white hover:bg-[color:var(--px-primary-strong)]"
                    type="button"
                    onClick={onRequestListing}
                  >
                    Ask for a listing
                  </button>
                ) : null}
                <Link href="/app/discover" onClick={() => onOpenChange(false)} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface)] px-4 text-sm font-bold text-[color:var(--px-primary-ink)]">
                  Browse listings
                </Link>
              </div>
              ) : null}
            </div>
          ) : null}

          <div className="mt-5">
            <h3 className="text-sm font-black text-[color:var(--px-text)]">Proposal and Deal history</h3>
            <p className="mt-1 text-xs leading-5 text-[color:var(--px-text-muted)]">
              Submitted versions are immutable. Both participants must accept the same version.
            </p>
            {records.length ? (
              <ol className="mt-3 grid gap-2">
                {records.map((event) => (
                  <li key={event.id} className="rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface-soft)] p-3">
                    <p className="text-xs font-black text-[color:var(--px-text)]">{event.type === "MILESTONE_SUBMITTED" ? "Delivery submitted" : event.type === "MILESTONE_APPROVED" ? "Delivery approved" : event.type === "SIMULATED_RELEASE_RECORDED" ? "Simulated release recorded" : event.type.replaceAll("_", " ")}</p>
                    <p className="mt-1 text-xs text-[color:var(--px-text-muted)]">{event.actorName || "PtahX system record"}</p>
                    {event.type === "MILESTONE_SUBMITTED" && typeof event.snapshot.title === "string" ? <p className="mt-1 break-words text-xs font-semibold text-[color:var(--px-text)]">{event.snapshot.title}</p> : null}
                    {event.type === "MILESTONE_APPROVED" && typeof event.snapshot.dealStatus === "string" ? <p className="mt-1 text-xs text-[color:var(--px-text-muted)]">Agreement status: {event.snapshot.dealStatus.replaceAll("_", " ").toLowerCase()}</p> : null}
                    {event.type === "SIMULATED_RELEASE_RECORDED" ? <p className="mt-1 text-xs text-[color:var(--px-text-muted)]">Simulation only. No real funds were released.</p> : null}
                    {event.dealHref || event.proposalHref ? (
                      <Link href={event.dealHref || event.proposalHref || "#"} onClick={() => onOpenChange(false)}
                        className="mt-2 inline-flex min-h-9 items-center gap-1 text-xs font-black text-[color:var(--px-primary-ink)] underline underline-offset-4">
                        {event.dealHref ? "Open Deal" : "Review locked proposal"} <ArrowUpRight aria-hidden size={14} />
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : <p className="mt-3 text-sm text-[color:var(--px-text-muted)]">No agreement records yet.</p>}
          </div>
          <p className="mt-4 flex items-start gap-2 border-t border-[color:var(--px-border)] pt-3 text-xs leading-5 text-[color:var(--px-text-muted)]">
            <ShieldAlert aria-hidden className="mt-0.5 shrink-0" size={16} />
            <span>Locking terms does not lock or hold money. Payments and real escrow are unavailable.</span>
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
