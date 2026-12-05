"use client";

import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
} from "react";
import {
  ArrowDown,
  Plus,
  Image as ImageIcon,
  Mic,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock3,
  Copy,
  Flag,
  Handshake,
  Info,
  Menu,
  MessageSquarePlus,
  LockKeyhole,
  MoreVertical,
  Pencil,
  Reply,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserRoundX,
  X,
} from "lucide-react";
import Link from "next/link";
import { ConversationDealOfferDialog } from "@/components/messages/conversation-deal-offer-dialog";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import { ChatDealRoom } from "@/components/messages/chat-deal-room";
import { FeatureDirectory } from "@/components/navigation/feature-directory";
import { useConfirm, useToast } from "@/components/ui/feedback-provider";
import {
  deleteMessageAction,
  editMessageAction,
  markConversationReadAction,
  removeConversationForMeAction,
  sendMessageAction,
  setConversationTypingAction,
} from "@/features/messages/actions";
import { acceptProposalAction, rejectProposalAction, raiseProposalObjectionAction } from "@/features/proposals/actions";
import { blockUserAction } from "@/features/network/actions";
import { shouldSubmitMessage } from "@/lib/messages/composer-keyboard";
import { isDealComposerTrigger } from "@/lib/messages/deal-trigger";
import {
  FALLBACK_RECOVERY_GRACE_MS,
  getFallbackActivity,
  getFallbackDelayMs,
} from "@/lib/messages/fallback-schedule";
import { areImageUploadsPaused, IMAGE_UPLOADS_PAUSED_MESSAGE } from "@/lib/uploads/image-upload-policy";
import { MAX_LOADED_CONVERSATIONS } from "@/lib/messages/limits";

type ReplyPreview = {
  body: string;
  deletedAt?: string | null;
  id: string;
  senderId: string;
  senderName: string;
};

export type WorkspaceMessage = {
  attachments?: { id: string; filename: string; url: string }[];
  body: string;
  canMutate?: boolean;
  /**
   * Server id assigned to an optimistic message once the send succeeds. The
   * optimistic copy is retained until a snapshot carries this id, so the
   * bubble never disappears between the action resolving and the next stream
   * tick. Only ever set on `local-` messages.
   */
  confirmedId?: string | null;
  createdAt: string;
  deletedAt?: string | null;
  editedAt?: string | null;
  id: string;
  readByCurrentUser?: boolean;
  readByOtherParticipants?: boolean;
  replyTo?: ReplyPreview | null;
  senderId: string;
  senderImageUrl?: string | null;
  senderName: string;
  status?: "sending" | "sent" | "failed";
};

export type WorkspaceConversationEvent = {
  actorName?: string | null;
  createdAt: string;
  dealHref?: string | null;
  id: string;
  proposalVersionId?: string | null;
  proposalHref?: string | null;
  snapshot: Record<string, unknown>;
  type:
    | "PROPOSAL_SUBMITTED"
    | "PROPOSAL_OBJECTION_RAISED"
    | "PROPOSAL_REVISION_CREATED"
    | "PROPOSAL_REVISION_SUBMITTED"
    | "PROPOSAL_ACCEPTED"
    | "PROPOSAL_REJECTED"
    | "DEAL_CREATED"
    | "DEAL_STATUS_CHANGED"
    | "MILESTONE_SUBMITTED"
    | "MILESTONE_APPROVED"
    | "SIMULATED_RELEASE_RECORDED";
};

export type WorkspaceConversation = {
  context?: string;
  deal?: {
    amountMinor: string;
    currency: string;
    id: string;
    settlementMode?: "SIMULATED" | "PROVIDER_DISABLED";
    status: string;
    title: string;
    versionLabel?: string;
  };
  dealHref?: string;
  dealOffer?: {
    currency: string;
    opportunityTitle: string;
  };
  events?: WorkspaceConversationEvent[];
  historyLoaded?: boolean;
  id: string;
  initialUnreadMessageId?: string | null;
  lastMessage?: string;
  messages: WorkspaceMessage[];
  olderMessagesCursor?: string | null;
  opportunityTitle?: string;
  participantId?: string | null;
  participantImageUrl?: string | null;
  participantName: string;
  participantPresence?: "hidden" | "online" | "recent" | "offline";
  participantIsTyping?: boolean;
  participantTypingUntil?: string | null;
  participantProfile?: {
    biography: string;
    headline: string;
    location?: string | null;
    skills: string[];
  };
  participantRole?: string;
  participantUsername?: string;
  timestamp?: string;
  unreadCount?: number;
};

type WorkspaceMessageMutation = {
  body: string;
  conversationId: string;
  deletedAt: string | null;
  editedAt: string | null;
  id: string;
};

type WorkspaceConversationListSnapshot = {
  ids: string[];
  nextCursor: string | null;
};

type WorkspaceRealtimeMessageEnvelope = {
  conversationId: string;
  message: WorkspaceMessage | null;
  messageId: string;
  operation: "INSERT" | "UPDATE" | "DELETE";
};

/**
 * Stamps the last-interaction ref used by the degraded polling schedule.
 *
 * Module scope keeps the clock read outside component render analysis; it is
 * only ever invoked from user-interaction paths.
 */
function markFallbackInteraction(ref: { current: number | null }) {
  ref.current = Date.now();
}

const subscribeToHydration = () => () => {};
const getBrowserSnapshot = () => true;
const getServerSnapshot = () => false;

export function MessageWorkspace({
  backHref,
  conversations,
  currentUserId,
  defaultConversationId,
  highlightEventId,
  highlightMessageId,
  initialMutationCursor,
  olderConversationsCursor,
  userRoles,
}: {
  backHref?: string;
  conversations: WorkspaceConversation[];
  currentUserId: string;
  defaultConversationId?: string;
  highlightEventId?: string;
  highlightMessageId?: string;
  initialMutationCursor?: string;
  olderConversationsCursor?: string | null;
  userRoles?: readonly string[];
}) {
  const [activeId, setActiveId] = useState(
    defaultConversationId ?? conversations[0]?.id ?? "",
  );
  const [activatedConversationId, setActivatedConversationId] = useState(
    defaultConversationId ?? "",
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState(
    Boolean(defaultConversationId),
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [conversationQuery, setConversationQuery] = useState("");
  const [conversationFilter, setConversationFilter] = useState<
    "all" | "unread" | "deals"
  >("all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editDraft, setEditDraft] = useState("");
  const [editingMessageId, setEditingMessageId] = useState("");
  const [editError, setEditError] = useState("");
  const [sendError, setSendError] = useState("");
  const [replyTarget, setReplyTarget] = useState<WorkspaceMessage | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState(
    highlightMessageId ?? highlightEventId ?? "",
  );
  const [syncedConversations, setSyncedConversations] = useState(
    () => conversations,
  );
  const [localMessages, setLocalMessages] = useState<
    Record<string, WorkspaceMessage[]>
  >({});
  const [liveState, setLiveState] = useState<
    "connecting" | "live" | "reconnecting" | "fallback"
  >("connecting");
  const [liveConnectionVersion, setLiveConnectionVersion] = useState(0);
  const [, startTransition] = useTransition();
  const [isOlderPending, startOlderTransition] = useTransition();
  const [isOlderConversationsPending, startOlderConversationsTransition] =
    useTransition();
  const [isEditPending, startEditTransition] = useTransition();
  const [openActionMenuMessageId, setOpenActionMenuMessageId] = useState("");
  const [dealOfferOpen, setDealOfferOpen] = useState(false);
  const [dealRoomOpen, setDealRoomOpen] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const typingStopTimerRef = useRef<number | null>(null);
  const typingLastSentAtRef = useRef(0);
  const draftStorageKey = `ptahx:messages:${currentUserId}:drafts`;
  const filterStorageKey = `ptahx:messages:${currentUserId}:filter`;
  const listScrollStorageKey = `ptahx:messages:${currentUserId}:list-scroll`;
  const queryStorageKey = `ptahx:messages:${currentUserId}:query`;
  const conversationButtonRefs = useRef<
    Record<string, HTMLButtonElement | null>
  >({});
  const conversationHeaderRef = useRef<HTMLDivElement>(null);
  // Epoch ms of the last meaningful interaction, used only to decide how
  // aggressively degraded polling should run. Not rendered.
  const lastInteractionAtRef = useRef<number | null>(null);
  /**
   * Records an interaction timestamp for the degraded polling schedule.
   *
   * Defined at module scope (see `markFallbackInteraction`) so the React
   * compiler does not treat the clock read as render-phase work: these calls
   * originate from user interactions, never from rendering.
   */
  const markInteraction = () => markFallbackInteraction(lastInteractionAtRef);
  const historyRef = useRef<HTMLDivElement>(null);
  const appNavigationScrollRef = useRef<{
    conversationId: string;
    distanceFromBottom: number;
  } | null>(null);
  const inlineDetailHistoryRef = useRef(false);
  const activeIdRef = useRef(activeId);
  const mobileDetailOpenRef = useRef(mobileDetailOpen);
  const syncedConversationsRef = useRef(syncedConversations);
  const historyScrollAnchorRef = useRef<{
    conversationId: string;
    entryId?: string;
    entryTop?: number;
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);
  const [historyAnchorVersion, setHistoryAnchorVersion] = useState(0);
  const [olderConversationCursor, setOlderConversationCursor] = useState(
    olderConversationsCursor ?? null,
  );
  // Read the real visibility up front so a foreground mount opens the stream on
  // the first commit instead of connecting a tick later. Not rendered into
  // markup, so this cannot cause a hydration mismatch.
  const [documentVisible, setDocumentVisible] = useState(
    () =>
      typeof document === "undefined" || document.visibilityState === "visible",
  );
  const [historyAtBottom, setHistoryAtBottom] = useState(false);
  const [historyPositioned, setHistoryPositioned] = useState(false);
  const [newMessageCount, setNewMessageCount] = useState(0);
  const useBrowserFormatting = useSyncExternalStore(
    subscribeToHydration,
    getBrowserSnapshot,
    getServerSnapshot,
  );
  const [isMobileViewport, setIsMobileViewport] = useState(
    () =>
      typeof window !== "undefined" &&
      (typeof window.matchMedia !== "function" ||
        window.matchMedia("(max-width: 1023px)").matches),
  );
  const isComposingRef = useRef(false);
  const historyAtBottomRef = useRef(false);
  const historyPositionedRef = useRef(false);
  /**
   * Opening a conversation always lands on the latest message.
   *
   * The unread divider is informational: it marks where unread history begins
   * so a user scrolling upward can find it. It deliberately does NOT own the
   * initial scroll destination, because a thread whose entire loaded history
   * is unread would otherwise open thousands of pixels above the newest
   * message. Only an explicit highlight target (a deep link to a specific
   * message or event) overrides latest positioning.
   */
  const pendingLatestPositionRef = useRef(
    highlightMessageId || highlightEventId
      ? ""
      : (defaultConversationId ?? conversations[0]?.id ?? ""),
  );
  const previousTimelineRef = useRef<{
    conversationId: string;
    messageIds: Set<string>;
  } | null>(null);
  const restoringHistoryRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const mutationCursorsRef = useRef<Record<string, string>>(
    defaultConversationId && initialMutationCursor
      ? { [defaultConversationId]: initialMutationCursor }
      : {},
  );
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const conversationAuthorizationAbortRef = useRef<AbortController | null>(
    null,
  );
  const conversationAuthorizationRequestRef = useRef(0);
  /**
   * Aborts the in-flight conversation snapshot when another is opened.
   *
   * The request-id guard already stops a stale response from being applied, but
   * the transfer still completes. Switching quickly between conversations left
   * several full snapshots downloading in parallel, each carrying its own
   * message page - paid for on a mobile connection and then discarded.
   */
  const conversationOpenAbortRef = useRef<AbortController | null>(null);
  const conversationOpenRequestRef = useRef(0);
  const fullHistoryConversationIdsRef = useRef(
    new Set(
      conversations
        .filter((conversation) => conversation.historyLoaded !== false)
        .map((conversation) => conversation.id),
    ),
  );
  const editingMessageIdRef = useRef(editingMessageId);
  const confirm = useConfirm();
  const toast = useToast();

  useLayoutEffect(() => {
    activeIdRef.current = activeId;
    historyAtBottomRef.current = historyAtBottom;
    historyPositionedRef.current = historyPositioned;
    mobileDetailOpenRef.current = mobileDetailOpen;
    syncedConversationsRef.current = syncedConversations;
    editingMessageIdRef.current = editingMessageId;
  }, [
    activeId,
    editingMessageId,
    historyAtBottom,
    historyPositioned,
    mobileDetailOpen,
    syncedConversations,
  ]);

  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    const saved = Number(
      readChatStorage(listScrollStorageKey) ?? 0,
    );
    if (saved > 0) node.scrollTop = saved;

    const save = () =>
      writeChatStorage(
        listScrollStorageKey,
        String(node.scrollTop),
      );
    node.addEventListener("scroll", save, { passive: true });
    return () => node.removeEventListener("scroll", save);
  }, [listScrollStorageKey]);

  useEffect(() => {
    let restoredDrafts: Record<string, string> = {};
    try {
      const storedDrafts = JSON.parse(
        readChatStorage(draftStorageKey) ?? "{}",
      ) as Record<string, unknown>;
      restoredDrafts = Object.fromEntries(
        Object.entries(storedDrafts).filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === "string" && Boolean(entry[1]),
        ),
      );
    } catch {
      writeChatStorage(draftStorageKey, "{}");
    }
    const restoredQuery =
      readChatStorage(queryStorageKey)?.slice(0, 120) ?? "";
    const restoredFilter = readChatStorage(filterStorageKey);
    let active = true;
    window.queueMicrotask(() => {
      if (!active) return;
      setDrafts((current) => ({ ...restoredDrafts, ...current }));
      setConversationQuery(restoredQuery);
      if (
        restoredFilter === "all" ||
        restoredFilter === "unread" ||
        restoredFilter === "deals"
      ) {
        setConversationFilter(restoredFilter);
      }
    });
    return () => {
      active = false;
    };
  }, [draftStorageKey, filterStorageKey, queryStorageKey]);

  useEffect(() => {
    const className = "ptahx-mobile-conversation-active";
    document.documentElement.classList.toggle(className, mobileDetailOpen);
    return () => document.documentElement.classList.remove(className);
  }, [mobileDetailOpen]);

  useEffect(() => {
    if (!isMobileViewport || !mobileDetailOpen) return;
    conversationHeaderRef.current?.focus();
  }, [activeId, isMobileViewport, mobileDetailOpen]);

  useEffect(() => {
    const updateVisibility = () =>
      setDocumentVisible(document.visibilityState === "visible" && navigator.onLine !== false);
    const resume = () => {
      updateVisibility();
      if (document.visibilityState === "visible") {
        setLiveConnectionVersion((version) => version + 1);
      }
    };
    const restorePage = (event: PageTransitionEvent) => {
      if (event.persisted) resume();
    };
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    const offline = () => { updateVisibility(); setLiveState("reconnecting"); };
    window.addEventListener("offline", offline);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", restorePage);
    return () => {
      document.removeEventListener("visibilitychange", updateVisibility);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", restorePage);
    };
  }, []);

  useEffect(() => () => conversationAuthorizationAbortRef.current?.abort(), []);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 1023px)");
    const updateViewport = () => setIsMobileViewport(media.matches);
    media.addEventListener?.("change", updateViewport);
    return () => media.removeEventListener?.("change", updateViewport);
  }, []);

  const toggleActionMenu = useCallback((messageId: string) => {
    setOpenActionMenuMessageId((current) =>
      current === messageId ? "" : messageId,
    );
  }, []);

  const closeActionMenu = useCallback(() => {
    setOpenActionMenuMessageId("");
  }, []);

  const updateConversations = useEffectEvent(
    (
      incoming: WorkspaceConversation[],
      messageMutations: WorkspaceMessageMutation[] = [],
      conversationList: WorkspaceConversationListSnapshot | null = null,
    ) => {
      if (conversationList) {
        setOlderConversationCursor(conversationList.nextCursor);
        if (
          activeIdRef.current &&
          !conversationList.ids.includes(activeIdRef.current) &&
          !incoming.some(
            (conversation) => conversation.id === activeIdRef.current,
          )
        ) {
          activeIdRef.current = "";
          setActivatedConversationId("");
          setActiveId("");
        }
      }
      setSyncedConversations((current) =>
        mergeWorkspaceConversationSnapshots(
          current,
          incoming,
          messageMutations,
          activeIdRef.current,
          conversationList,
          highlightMessageId,
          highlightEventId,
        ),
      );
      // Retire optimistic copies the incoming snapshot now covers. Done here
      // rather than in an effect so the authoritative message and the removal
      // of its placeholder land in the same commit.
      setLocalMessages((current) =>
        retireConfirmedLocalMessages(current, incoming),
      );
    },
  );

  const reconcileConversationSnapshot = useEffectEvent(
    async (
      incoming: NonNullable<ReturnType<typeof parseConversationStreamEnvelope>>,
    ) => {
      const conversationList = incoming.conversationList;
      if (!conversationList) {
        updateConversations(
          incoming.conversations,
          incoming.messageMutations,
          null,
        );
        return;
      }

      const requestVersion = ++conversationAuthorizationRequestRef.current;
      conversationAuthorizationAbortRef.current?.abort();
      conversationAuthorizationAbortRef.current = null;
      if (!conversationList.nextCursor) {
        updateConversations(
          incoming.conversations,
          incoming.messageMutations,
          conversationList,
        );
        return;
      }

      const listedIds = new Set(conversationList.ids);
      const incomingIds = new Set(
        incoming.conversations.map((conversation) => conversation.id),
      );
      const omittedIds = syncedConversationsRef.current
        .map((conversation) => conversation.id)
        .filter((id) => !listedIds.has(id) && !incomingIds.has(id));
      if (!omittedIds.length) {
        updateConversations(
          incoming.conversations,
          incoming.messageMutations,
          conversationList,
        );
        return;
      }

      const controller = new AbortController();
      conversationAuthorizationAbortRef.current = controller;
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      let authorizedIds: string[] | null = null;
      try {
        const response = await fetch("/api/messages/authorization", {
          body: JSON.stringify({ conversationIds: omittedIds }),
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => null)) as {
          ids?: unknown;
        } | null;
        if (
          response.ok &&
          Array.isArray(payload?.ids) &&
          payload.ids.length <= MAX_LOADED_CONVERSATIONS &&
          payload.ids.every((id) => typeof id === "string")
        ) {
          authorizedIds = payload.ids;
        }
      } catch {
        // A later bounded refresh retries without treating network failure as revocation.
      } finally {
        window.clearTimeout(timeout);
        if (conversationAuthorizationAbortRef.current === controller) {
          conversationAuthorizationAbortRef.current = null;
        }
      }
      if (requestVersion !== conversationAuthorizationRequestRef.current)
        return;
      if (!authorizedIds) {
        updateConversations(
          incoming.conversations,
          incoming.messageMutations,
          null,
        );
        return;
      }

      updateConversations(incoming.conversations, incoming.messageMutations, {
        ...conversationList,
        ids: [
          ...new Set([
            ...conversationList.ids,
            ...incoming.conversations.map((conversation) => conversation.id),
            ...authorizedIds,
          ]),
        ],
      });
    },
  );

  const applyRealtimeMessage = useEffectEvent(
    (incoming: WorkspaceRealtimeMessageEnvelope) => {
      if (incoming.conversationId !== activeIdRef.current) return;
      setSyncedConversations((current) =>
        sortWorkspaceConversations(
          current.map((conversation) => {
            if (conversation.id !== incoming.conversationId)
              return conversation;
            if (incoming.operation === "DELETE") {
              const deletedMessage = conversation.messages.find(
                (message) => message.id === incoming.messageId,
              );
              return withWorkspaceConversationSummary({
                ...conversation,
                messages: conversation.messages
                  .filter((message) => message.id !== incoming.messageId)
                  .map((message) =>
                    message.replyTo?.id === incoming.messageId
                      ? { ...message, replyTo: null }
                      : message,
                  ),
                unreadCount:
                  deletedMessage &&
                  deletedMessage.senderId !== currentUserId &&
                  !deletedMessage.readByCurrentUser
                    ? Math.max(0, (conversation.unreadCount ?? 0) - 1)
                    : conversation.unreadCount,
              });
            }
            if (!incoming.message) return conversation;

            const existingMessage = conversation.messages.find(
              (message) => message.id === incoming.messageId,
            );
            const messages = mergeWorkspaceMessages(
              conversation.messages.map((message) =>
                message.replyTo?.id === incoming.messageId
                  ? {
                      ...message,
                      replyTo: {
                        body: incoming.message!.body,
                        deletedAt: incoming.message!.deletedAt,
                        id: incoming.message!.id,
                        senderId: incoming.message!.senderId,
                        senderName: incoming.message!.senderName,
                      },
                    }
                  : message,
              ),
              [incoming.message],
            );
            const isIncomingInsert =
              incoming.operation === "INSERT" &&
              !existingMessage &&
              incoming.message.senderId !== currentUserId;
            return withWorkspaceConversationSummary({
              ...conversation,
              messages,
              unreadCount:
                (conversation.unreadCount ?? 0) + (isIncomingInsert ? 1 : 0),
            });
          }),
        ),
      );
      if (incoming.message) {
        setLocalMessages((current) =>
          retireConfirmedLocalMessages(current, [
            {
              id: incoming.conversationId,
              messages: [incoming.message!],
              participantName: "",
            },
          ]),
        );
      }
      window.dispatchEvent(new Event("ptahx-unread-refresh"));
    },
  );

  const openHistoryConversation = useEffectEvent(
    async (conversationId: string) => {
      const requestId = ++conversationOpenRequestRef.current;
      try {
        const response = await fetch(
          `/api/messages/sync?conversationId=${encodeURIComponent(conversationId)}`,
          { cache: "no-store" },
        );
        if (requestId !== conversationOpenRequestRef.current) return;
        if (!response.ok) {
          setSyncedConversations((current) =>
            current.filter(
              (conversation) => conversation.id !== conversationId,
            ),
          );
          return;
        }
        const incoming = parseConversationStreamEnvelope(await response.json());
        if (requestId !== conversationOpenRequestRef.current) return;
        if (
          !incoming ||
          !incoming.conversations.some(
            (conversation) => conversation.id === conversationId,
          )
        ) {
          setSyncedConversations((current) =>
            current.filter(
              (conversation) => conversation.id !== conversationId,
            ),
          );
          return;
        }
        if (incoming.mutationCursor) {
          mutationCursorsRef.current[conversationId] = incoming.mutationCursor;
        }
        if (incoming.conversationList) {
          setOlderConversationCursor(incoming.conversationList.nextCursor);
        }
        setSyncedConversations((current) =>
          mergeWorkspaceConversationSnapshots(
            current,
            incoming.conversations,
            incoming.messageMutations,
            activeIdRef.current,
            incoming.conversationList,
            highlightMessageId,
            highlightEventId,
          ),
        );
        pendingLatestPositionRef.current = conversationId;
        historyPositionedRef.current = false;
        historyAtBottomRef.current = false;
        setHistoryPositioned(false);
        setHistoryAtBottom(false);
        setNewMessageCount(0);
        setReplyTarget(null);
        setSendError("");
        setDetailsOpen(false);
        inlineDetailHistoryRef.current = true;
        setActivatedConversationId(conversationId);
        setActiveId(conversationId);
        setMobileDetailOpen(true);
        document.documentElement.classList.add(
          "ptahx-mobile-conversation-active",
        );
      } catch {
        if (requestId !== conversationOpenRequestRef.current) return;
        // Keep the current authorized conversation visible on transient failures.
      }
    },
  );

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const conversationId = (
        event.state as {
          ptahxMessagesConversationId?: unknown;
        } | null
      )?.ptahxMessagesConversationId;
      if (
        typeof conversationId === "string" &&
        syncedConversationsRef.current.some(
          (conversation) => conversation.id === conversationId,
        )
      ) {
        void openHistoryConversation(conversationId);
        return;
      }
      if (!inlineDetailHistoryRef.current && !mobileDetailOpenRef.current) {
        return;
      }
      inlineDetailHistoryRef.current = false;
      setActivatedConversationId("");
      setMobileDetailOpen(false);
      window.requestAnimationFrame(() => {
        conversationButtonRefs.current[activeIdRef.current]?.focus();
      });
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if (backHref) return;
    const conversationId = (
      window.history.state as {
        ptahxMessagesConversationId?: unknown;
      } | null
    )?.ptahxMessagesConversationId;
    if (
      typeof conversationId === "string" &&
      !mobileDetailOpenRef.current &&
      syncedConversationsRef.current.some(
        (conversation) => conversation.id === conversationId,
      )
    ) {
      // Next may remount this workspace while traversing same-URL entries.
      // Reauthorize before restoring the conversation from the history state.
      void openHistoryConversation(conversationId);
    }
  }, [backHref]);

  /**
   * Live message transport.
   *
   * Streams only while the tab is visible. Realtime events deliver active
   * messages immediately, while bounded snapshots reconcile conversation-list
   * state and anything missed during reconnects.
   */
  useEffect(() => {
    if (!documentVisible) return;
    let active = true;
    let eventSource: EventSource | null = null;
    let fallbackTimer: number | null = null;
    let readinessTimer: number | null = null;
    let realtimeReady = false;
    let fallbackTicks = 0;
    let fallbackRunning = false;
    // Bumped whenever degraded mode is torn down. An in-flight probe or sync
    // that resolves after Realtime recovered belongs to an older generation and
    // must not reschedule polling or overwrite newer state.
    let fallbackGeneration = 0;
    // Latest server-issued change marker. Opaque to the client; no client clock
    // participates in change detection.
    let changeVersion: string | null = null;
    // The mutation cursor intentionally trails recent writes. Even when the
    // aggregate marker is stable, a later catch-up can reveal older edits.
    let lastSuccessfulSyncAt: number | null = null;
    let mutationBacklog = false;
    // Start of the current degraded episode. The server retries its own
    // Realtime subscription during an outage and emits a reconciliation on each
    // brief success; treating every one of those as full recovery reset the
    // backoff and pinned a flapping outage at the responsive interval. Backoff
    // is only reset once the stream has stayed healthy past this grace window.
    let degradedSince: number | null = null;
    let unavailableHandled = false;
    let syncInFlight = false;
    let syncVersion = 0;
    let freshHistoryId: string | null = null;
    const transportRequests = new Set<AbortController>();
    const abortTransportRequests = () => {
      for (const controller of transportRequests) controller.abort();
      transportRequests.clear();
    };
    // Bound both the request and its response body, and cancel obsolete work.
    const fetchTransportJson = async (url: string) => {
      const controller = new AbortController();
      transportRequests.add(controller);
      const timeout = window.setTimeout(() => controller.abort(), 12_000);
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        return { ok: response.ok, status: response.status, payload: response.ok ? await response.json() : null };
      } finally {
        window.clearTimeout(timeout);
        transportRequests.delete(controller);
      }
    };
    /**
     * Stops degraded polling.
     *
     * `resetBackoff` must only be true when Realtime genuinely recovered. The
     * server retries its own subscription and emits `stream-error` on each
     * failed attempt; treating those as recovery reset the tick counter every
     * few seconds and pinned the client at the responsive interval for the
     * whole outage - the backoff never engaged.
     */
    const stopFallback = ({ resetBackoff }: { resetBackoff: boolean }) => {
      // Only a sustained healthy period clears the backoff. A recovery that
      // arrives moments after the outage started is most likely the server's
      // own retry succeeding briefly, not the outage ending.
      if (resetBackoff) {
        const sustained =
          degradedSince === null ||
          Date.now() - degradedSince >= FALLBACK_RECOVERY_GRACE_MS;
        if (sustained) {
          fallbackTicks = 0;
          degradedSince = null;
        }
      }
      abortTransportRequests();
      fallbackGeneration += 1;
      syncVersion += 1;
      changeVersion = null;
      mutationBacklog = false;
      lastSuccessfulSyncAt = Date.now();
      fallbackRunning = false;
      if (fallbackTimer === null) return;
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    };
    const recoverAuthorizedList = async () => {
      if (unavailableHandled) return;
      unavailableHandled = true;
      syncVersion += 1;
      conversationOpenRequestRef.current += 1;
      eventSource?.close();
      if (readinessTimer !== null) window.clearTimeout(readinessTimer);
      stopFallback({ resetBackoff: true });
      setActivatedConversationId("");
      setMobileDetailOpen(false);
      setLocalMessages({});
      setReplyTarget(null);
      setSyncedConversations([]);
      setLiveState("fallback");
      try {
        const response = await fetchTransportJson("/api/messages/sync");
        if (!response.ok) return;
        const incoming = parseConversationStreamEnvelope(response.payload);
        if (!active || !incoming) return;
        const authorizedConversations = sortWorkspaceConversations(
          applyWorkspaceMessageMutations(
            incoming.conversations,
            incoming.messageMutations,
          ),
        );
        setSyncedConversations(authorizedConversations);
        if (incoming.conversationList) {
          setOlderConversationCursor(incoming.conversationList.nextCursor);
        }
        setActiveId(authorizedConversations[0]?.id ?? "");
        setLiveConnectionVersion((version) => version + 1);
      } catch {
        // Private conversation state remains cleared when access cannot be recovered.
      }
    };
    const replaceExpiredHistory = (incoming: NonNullable<ReturnType<typeof parseConversationStreamEnvelope>>) => {
      const id = freshHistoryId;
      if (!id) return;
      const fresh = incoming.conversations.find((item) => item.id === id && item.historyLoaded === true);
      if (!fresh) return;
      freshHistoryId = null;
      setSyncedConversations((current) => current.map((item) => item.id === id ? fresh : item));
      setReplyTarget(null);
    };
    const sync = async (): Promise<boolean> => {
      if (syncInFlight) return false;
      syncInFlight = true;
      const requestVersion = ++syncVersion;
      let expiredCursor = false;
      try {
        const params = new URLSearchParams();
        if (activeId) {
          params.set("conversationId", activeId);
          const mutationCursor = mutationCursorsRef.current[activeId];
          if (mutationCursor) params.set("mutationCursor", mutationCursor);
        }
        let response = await fetchTransportJson(`/api/messages/sync${params.size ? `?${params}` : ""}`);
        if (!active || requestVersion !== syncVersion) return false;
        if (response.status === 400 && activeId && params.has("mutationCursor")) {
          // A stale cursor is not loss of access. Get a fresh authorized
          // snapshot and discard potentially stale older message history.
          delete mutationCursorsRef.current[activeId];
          freshHistoryId = activeId;
          expiredCursor = true;
          params.delete("mutationCursor");
          response = await fetchTransportJson(`/api/messages/sync?${params}`);
          if (!active || requestVersion !== syncVersion) return false;
        }
        if ([401, 403, 404].includes(response.status)) {
          void recoverAuthorizedList();
          return false;
        }
        if (!response.ok) return false;
        const incoming = parseConversationStreamEnvelope(response.payload);
        if (active && requestVersion === syncVersion && incoming) {
          if (activeId && incoming.mutationCursor) {
            mutationCursorsRef.current[activeId] = incoming.mutationCursor;
          }
          replaceExpiredHistory(incoming);
          await reconcileConversationSnapshot(incoming);
          if (!active || requestVersion !== syncVersion) return false;
          mutationBacklog = incoming.mutationHasMore;
          lastSuccessfulSyncAt = Date.now();
          if (expiredCursor) {
            setLiveConnectionVersion((version) => version + 1);
          }
          return true;
        }
        return false;
      } catch {
        // Keep the marker unacknowledged so the next fallback tick retries.
        return false;
      } finally {
        syncInFlight = false;
      }
    };

    // Degraded polling is adaptive rather than a fixed 5s interval: a sustained
    // outage on an idle thread backs off toward `FALLBACK_MAX_MS`, a hidden tab
    // stops entirely, and recent interaction restores the responsive interval.
    // A fixed interval cost up to ~12 req/min and ~940 KB/min per open
    // conversation, which is too expensive to sustain while Realtime is down.
    /**
     * Cheap "did anything change?" check.
     *
     * Returns true when reconciliation is required. Any non-OK response (or a
     * network error) falls back to reconciling, so degraded mode fails safe:
     * an unreliable probe must never silently suppress real updates.
     *
     * Access loss (401/403/404) is delegated to the full sync path, which owns
     * the authorized-list recovery behaviour.
     */
    const probeChanged = async (): Promise<{ changed: boolean; version: string | null }> => {
      const params = new URLSearchParams();
      if (activeId) params.set("conversationId", activeId);
      if (changeVersion) params.set("since", changeVersion);
      try {
        const response = await fetchTransportJson(`/api/messages/check${params.size ? `?${params}` : ""}`);
        if (!response.ok) return { changed: true, version: null };
        const payload: unknown = response.payload;
        if (
          typeof payload !== "object" ||
          payload === null ||
          typeof (payload as { changed?: unknown }).changed !== "boolean"
        ) {
          return { changed: true, version: null };
        }
        const next = (payload as { version?: unknown }).version;
        const changed = (payload as { changed: boolean }).changed;
        return { changed, version: typeof next === "string" && next ? next : null };
      } catch {
        return { changed: true, version: null };
      }
    };

    const scheduleFallback = () => {
      if (!active) return;
      const activity = getFallbackActivity({
        documentVisible:
          typeof document === "undefined"
            ? true
            : document.visibilityState === "visible",
        lastInteractionAt: lastInteractionAtRef.current,
      });
      const delay = getFallbackDelayMs({
        activity,
        consecutiveFailures: fallbackTicks,
      });
      if (delay === null) return;
      fallbackTimer = window.setTimeout(async () => {
        if (!active) return;
        fallbackTicks += 1;
        fallbackTimer = null;
        // Only pay for a full snapshot when the cheap probe says something
        // actually changed.
        const generation = fallbackGeneration;
        // Drain at most one bounded page per tick, without requiring a new
        // message. Periodic reconciliation also catches mutations that have
        // crossed the server safety window and keeps the cursor from expiring.
        const catchUpDue = Boolean(activeId) && (mutationBacklog || (lastSuccessfulSyncAt !== null && Date.now() - lastSuccessfulSyncAt >= 60_000));
        const probe = catchUpDue
          ? { changed: true, version: null }
          : await probeChanged();
        if (!active || generation !== fallbackGeneration) return;
        const reconciled = !probe.changed || await sync();
        if (!active || generation !== fallbackGeneration) return;
        // A probe only observes the server version. Acknowledge it after the
        // corresponding snapshot was successfully applied, not on observation.
        if (reconciled && probe.version) changeVersion = probe.version;
        scheduleFallback();
      }, delay);
    };

    const startFallback = () => {
      // `fallbackRunning` rather than `fallbackTimer`: the timer is null while
      // an awaited sync is in flight, and the server emits a `stream-error` on
      // every failed Realtime retry. Keying off the timer alone let those
      // retries start a second, immediate polling cycle.
      if (fallbackRunning) return;
      fallbackRunning = true;
      if (degradedSince === null) degradedSince = Date.now();
      setLiveState((state) => (state === "live" ? "reconnecting" : "fallback"));
      void sync();
      scheduleFallback();
    };

    if (typeof EventSource === "undefined") {
      startFallback();
    } else {
      const params = new URLSearchParams();
      if (activeId) {
        params.set("conversationId", activeId);
        const mutationCursor = mutationCursorsRef.current[activeId];
        if (mutationCursor) params.set("mutationCursor", mutationCursor);
      }
      const url = `/api/messages/events${params.size ? `?${params}` : ""}`;
      eventSource = new EventSource(url);
      eventSource.addEventListener("open", () => {
        if (!active) return;
        realtimeReady = false;
        if (readinessTimer !== null) window.clearTimeout(readinessTimer);
        // A connected HTTP stream is not proof that the database subscription
        // is healthy. Fall back if it never completes its initial handshake.
        readinessTimer = window.setTimeout(() => {
          readinessTimer = null;
          if (active && !realtimeReady) startFallback();
        }, 3_000);
      });
      eventSource.addEventListener("realtime-ready", () => {
        if (!active) return;
        realtimeReady = true;
        if (readinessTimer !== null) window.clearTimeout(readinessTimer);
        readinessTimer = null;
        stopFallback({ resetBackoff: true });
        setLiveState("live");
      });
      eventSource.addEventListener("conversations", (event) => {
        if (!active) return;
        syncVersion += 1;
        let incoming: ReturnType<typeof parseConversationStreamEnvelope> = null;
        try {
          incoming = parseConversationStreamEnvelope(
            JSON.parse((event as MessageEvent).data),
          );
        } catch {
          return;
        }
        if (incoming) {
          const messageEvent = event as MessageEvent;
          if (activeId && messageEvent.lastEventId) {
            mutationCursorsRef.current[activeId] = messageEvent.lastEventId;
          }
          replaceExpiredHistory(incoming);
          void reconcileConversationSnapshot(incoming);
          if (realtimeReady) {
            stopFallback({ resetBackoff: true });
            setLiveState("live");
          }
          window.dispatchEvent(new Event("ptahx-unread-refresh"));
        }
      });
      eventSource.addEventListener("conversation-message", (event) => {
        if (!active) return;
        let incoming: WorkspaceRealtimeMessageEnvelope | null = null;
        try {
          incoming = parseRealtimeMessageEnvelope(
            JSON.parse((event as MessageEvent).data),
          );
        } catch {
          return;
        }
        if (!incoming) return;
        applyRealtimeMessage(incoming);
        if (realtimeReady) {
          stopFallback({ resetBackoff: true });
          setLiveState("live");
        }
      });
      eventSource.addEventListener("mutation-checkpoint", (event) => {
        if (!active || !activeId) return;
        const messageEvent = event as MessageEvent;
        if (messageEvent.lastEventId) {
          mutationCursorsRef.current[activeId] = messageEvent.lastEventId;
        }
      });
      eventSource.addEventListener("stream-error", () => {
        if (!active) return;
        realtimeReady = false;
        setLiveState("reconnecting");
        startFallback();
      });
      eventSource.addEventListener("unavailable", () => {
        if (!active) return;
        void recoverAuthorizedList();
      });
      eventSource.onerror = () => {
        if (!active) return;
        realtimeReady = false;
        setLiveState("reconnecting");
        // A mutation cursor older than the server's retention window is
        // rejected with 400, which closes the stream permanently. Replaying it
        // on reconnect would fail the same way, so drop it and let the next
        // connection start from a fresh baseline.
        if (
          activeId &&
          eventSource?.readyState === EventSource.CLOSED &&
          mutationCursorsRef.current[activeId]
        ) {
          // Keep this transport generation alive while the fallback obtains
          // a fresh authorized snapshot, then reopen the SSE connection.
          freshHistoryId = activeId;
          delete mutationCursorsRef.current[activeId];
          void sync().finally(() => {
            if (active) setLiveConnectionVersion((version) => version + 1);
          });
          return;
        }
        startFallback();
      };
    }

    return () => {
      active = false;
      syncVersion += 1;
      eventSource?.close();
      if (readinessTimer !== null) window.clearTimeout(readinessTimer);
      stopFallback({ resetBackoff: true });
    };
  }, [activeId, documentVisible, liveConnectionVersion]);

  const activeConversation =
    syncedConversations.find((conversation) => conversation.id === activeId) ??
    syncedConversations[0];
  const historyVisible =
    Boolean(activeConversation) && (!isMobileViewport || mobileDetailOpen);

  useEffect(() => {
    const node = historyRef.current;
    if (!node || !historyVisible) {
      historyAtBottomRef.current = false;
      setHistoryAtBottom(false);
      return;
    }
    const conversationId = activeConversation?.id;
    const positionDeadline = Date.now() + 10_000;
    const positionPendingLatest = () => {
      if (
        !conversationId ||
        !node.clientHeight ||
        highlightedMessageId ||
        pendingLatestPositionRef.current !== conversationId
      ) {
        return false;
      }
      node.scrollTop = node.scrollHeight;
      historyPositionedRef.current = true;
      historyAtBottomRef.current = true;
      setHistoryPositioned(true);
      setHistoryAtBottom(true);
      setNewMessageCount(0);
      return true;
    };
    positionPendingLatest();
    let positionFrame = 0;
    const continuePendingPosition = () => {
      if (pendingLatestPositionRef.current !== conversationId) {
        return;
      }
      if (Date.now() >= positionDeadline) {
        positionPendingLatest();
        if (pendingLatestPositionRef.current === conversationId) {
          pendingLatestPositionRef.current = "";
        }
        return;
      }
      positionPendingLatest();
      positionFrame = window.requestAnimationFrame(continuePendingPosition);
    };
    positionFrame = window.requestAnimationFrame(continuePendingPosition);
    let positionTimer = 0;
    const continueTimedPosition = () => {
      if (pendingLatestPositionRef.current !== conversationId) {
        return;
      }
      if (Date.now() >= positionDeadline) {
        positionPendingLatest();
        if (pendingLatestPositionRef.current === conversationId) {
          pendingLatestPositionRef.current = "";
        }
        return;
      }
      positionPendingLatest();
      positionTimer = window.setTimeout(continueTimedPosition, 100);
    };
    positionTimer = window.setTimeout(continueTimedPosition, 100);
    const stopPendingPosition = () => {
      if (pendingLatestPositionRef.current === conversationId) {
        pendingLatestPositionRef.current = "";
      }
    };
    const updateHistoryPosition = () => {
      if (!node.clientHeight || !historyPositionedRef.current) {
        historyAtBottomRef.current = false;
        setHistoryAtBottom(false);
        return;
      }
      const distanceFromBottom =
        node.scrollHeight - node.scrollTop - node.clientHeight;
      const atBottom = distanceFromBottom <= 72;
      historyAtBottomRef.current = atBottom;
      setHistoryAtBottom(atBottom);
      if (atBottom) setNewMessageCount(0);
    };
    updateHistoryPosition();
    const handleHistoryScroll = () => updateHistoryPosition();
    node.addEventListener("scroll", handleHistoryScroll, { passive: true });
    node.addEventListener("pointerdown", stopPendingPosition, {
      passive: true,
    });
    node.addEventListener("touchstart", stopPendingPosition, { passive: true });
    node.addEventListener("wheel", stopPendingPosition, { passive: true });
    let previousScrollHeight = node.scrollHeight;
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            const wasAtBottomBeforeResize =
              previousScrollHeight - node.scrollTop - node.clientHeight <= 72;
            if (
              !positionPendingLatest() &&
              (historyAtBottomRef.current || wasAtBottomBeforeResize) &&
              !restoringHistoryRef.current
            ) {
              node.scrollTop = node.scrollHeight;
            }
            previousScrollHeight = node.scrollHeight;
            updateHistoryPosition();
          });
    resizeObserver?.observe(node);
    if (node.firstElementChild) {
      resizeObserver?.observe(node.firstElementChild);
    }
    const viewport = window.visualViewport;
    const handleViewportResize = () => updateHistoryPosition();
    viewport?.addEventListener("resize", handleViewportResize);
    return () => {
      window.cancelAnimationFrame(positionFrame);
      window.clearTimeout(positionTimer);
      node.removeEventListener("scroll", handleHistoryScroll);
      node.removeEventListener("pointerdown", stopPendingPosition);
      node.removeEventListener("touchstart", stopPendingPosition);
      node.removeEventListener("wheel", stopPendingPosition);
      resizeObserver?.disconnect();
      viewport?.removeEventListener("resize", handleViewportResize);
    };
  }, [activeConversation?.id, highlightedMessageId, historyVisible]);

  const draft = drafts[activeConversation?.id ?? activeId] ?? "";

  useLayoutEffect(() => {
    resizeMessageComposer(composerRef.current);
  }, [activeConversation?.id, draft]);

  const visibleConversations = useMemo(() => {
    const query = conversationQuery.trim().toLocaleLowerCase();
    return syncedConversations.filter((conversation) => {
      if (conversationFilter === "unread" && !conversation.unreadCount)
        return false;
      if (conversationFilter === "deals" && !conversation.dealHref && !conversation.dealOffer)
        return false;
      if (!query) return true;
      return [
        conversation.participantName,
        conversation.participantUsername,
        conversation.opportunityTitle,
        conversation.context,
        conversation.lastMessage,
      ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [conversationFilter, conversationQuery, syncedConversations]);
  const messages = useMemo(() => {
    if (!activeConversation) return [];
    const persisted = activeConversation.messages ?? [];
    const pending = localMessages[activeConversation.id] ?? [];
    if (!pending.length) return persisted;
    // Guard the window between the server echo arriving and the reconciliation
    // effect running, during which both copies would otherwise be rendered.
    const persistedIds = new Set(persisted.map((message) => message.id));
    return [
      ...persisted,
      ...pending.filter(
        (entry) =>
          !(entry.confirmedId && persistedIds.has(entry.confirmedId)) &&
          !(
            entry.status === "sent" &&
            persisted.some(
              (message) =>
                message.senderId === entry.senderId &&
                message.body === entry.body,
            )
          ),
      ),
    ];
  }, [activeConversation, localMessages]);
  const timeline = useMemo(
    () =>
      [
        ...messages.map((message) => ({
          createdAt: message.createdAt,
          id: message.id,
          kind: "message" as const,
          message,
        })),
        ...(activeConversation?.events ?? []).map((conversationEvent) => ({
          conversationEvent,
          createdAt: conversationEvent.createdAt,
          id: conversationEvent.id,
          kind: "event" as const,
        })),
      ].sort((a, b) => {
        const timeDifference =
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        return timeDifference || a.id.localeCompare(b.id);
      }),
    [activeConversation?.events, messages],
  );
  const latestPersistedEntry = [...timeline]
    .reverse()
    .find((entry) => entry.kind === "event" || !entry.id.startsWith("local-"));
  const latestEntryId = latestPersistedEntry?.id;
  const latestEntryKind = latestPersistedEntry?.kind;

  const loadOlderMessages = () => {
    const conversationId = activeConversation?.id;
    const cursor = activeConversation?.olderMessagesCursor;
    const node = historyRef.current;
    if (!conversationId || !cursor || isOlderPending) return;
    if (node) {
      const nodeTop = node.getBoundingClientRect().top;
      const anchorElement = Array.from(
        node.querySelectorAll<HTMLElement>(
          "[data-message-id], [data-event-id]",
        ),
      ).find((entry) => entry.getBoundingClientRect().bottom >= nodeTop);
      historyScrollAnchorRef.current = {
        conversationId,
        entryId:
          anchorElement?.dataset.messageId ?? anchorElement?.dataset.eventId,
        entryTop: anchorElement?.getBoundingClientRect().top,
        scrollHeight: node.scrollHeight,
        scrollTop: node.scrollTop,
      };
      restoringHistoryRef.current = true;
      historyAtBottomRef.current = false;
      setHistoryAtBottom(false);
    }
    setSendError("");

    startOlderTransition(async () => {
      try {
        const response = await fetch(
          `/api/messages/history?conversationId=${encodeURIComponent(conversationId)}&cursor=${encodeURIComponent(cursor)}`,
          { cache: "no-store" },
        );
        const payload = parseMessagePageEnvelope(await response.json());
        if (!response.ok || !payload) {
          throw new Error("Unable to load older messages.");
        }
        const existingMessageIds = new Set(
          activeConversation?.messages.map((message) => message.id),
        );
        const addedMessages = payload.items.some(
          (message) => !existingMessageIds.has(message.id),
        );
        setSyncedConversations((current) =>
          current.map((conversation) =>
            conversation.id === conversationId
              ? {
                  ...conversation,
                  messages: mergeWorkspaceMessages(
                    conversation.messages,
                    payload.items,
                  ),
                  olderMessagesCursor: payload.nextCursor,
                }
              : conversation,
          ),
        );
        if (addedMessages) {
          setHistoryAnchorVersion((version) => version + 1);
        } else {
          historyScrollAnchorRef.current = null;
          restoringHistoryRef.current = false;
        }
      } catch {
        historyScrollAnchorRef.current = null;
        restoringHistoryRef.current = false;
        toast({
          description: "Please try again.",
          title: "Unable to load older messages",
          tone: "error",
        });
      }
    });
  };

  const loadOlderConversations = () => {
    if (!olderConversationCursor || isOlderConversationsPending) return;

    startOlderConversationsTransition(async () => {
      try {
        const response = await fetch(
          `/api/messages/conversations?cursor=${encodeURIComponent(olderConversationCursor)}`,
          { cache: "no-store" },
        );
        const payload = parseConversationPageEnvelope(await response.json());
        if (!response.ok || !payload) {
          throw new Error("Unable to load older conversations.");
        }
        const currentIds = new Set(
          syncedConversationsRef.current.map((conversation) => conversation.id),
        );
        const addedCount = payload.items.filter(
          (conversation) => !currentIds.has(conversation.id),
        ).length;
        const reachedLimit =
          currentIds.size + addedCount >= MAX_LOADED_CONVERSATIONS;
        setSyncedConversations((current) => {
          const byId = new Map(
            current.map((conversation) => [conversation.id, conversation]),
          );
          for (const conversation of payload.items) {
            if (!byId.has(conversation.id))
              byId.set(conversation.id, conversation);
          }
          return sortWorkspaceConversations([...byId.values()]).slice(
            0,
            MAX_LOADED_CONVERSATIONS,
          );
        });
        setOlderConversationCursor(reachedLimit ? null : payload.nextCursor);
      } catch {
        toast({
          description: "Please try again.",
          title: "Unable to load older conversations",
          tone: "error",
        });
      }
    });
  };

  const preserveHistoryAcrossAppNavigation = (open: boolean) => {
    const node = historyRef.current;
    const conversationId = activeConversation?.id;
    if (open) {
      appNavigationScrollRef.current =
        node && conversationId
          ? {
              conversationId,
              distanceFromBottom:
                node.scrollHeight - node.scrollTop - node.clientHeight,
            }
          : null;
      return;
    }

    const anchor = appNavigationScrollRef.current;
    appNavigationScrollRef.current = null;
    if (!anchor) return;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const current = historyRef.current;
        if (!current || activeIdRef.current !== anchor.conversationId) return;
        current.scrollTop = Math.max(
          0,
          current.scrollHeight -
            current.clientHeight -
            anchor.distanceFromBottom,
        );
      });
    });
  };

  useLayoutEffect(() => {
    const node = historyRef.current;
    const conversationId = activeConversation?.id;
    if (
      !node ||
      !conversationId ||
      !historyVisible ||
      !node.clientHeight ||
      highlightedMessageId ||
      pendingLatestPositionRef.current !== conversationId
    ) {
      return;
    }
    node.scrollTo({ behavior: "auto", top: node.scrollHeight });
    historyPositionedRef.current = true;
    historyAtBottomRef.current = true;
    setHistoryPositioned(true);
    setHistoryAtBottom(true);
    setNewMessageCount(0);
    const frame = window.requestAnimationFrame(() => {
      node.scrollTop = node.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    activeConversation?.id,
    highlightedMessageId,
    historyVisible,
    timeline.length,
  ]);

  useEffect(() => {
    const conversationId = activeConversation?.id;
    if (!conversationId) return;
    const messageIds = new Set(
      timeline
        .filter(
          (entry) =>
            entry.kind === "message" &&
            entry.message.senderId !== currentUserId &&
            !entry.message.id.startsWith("local-"),
        )
        .map((entry) => entry.id),
    );
    const previous = previousTimelineRef.current;
    previousTimelineRef.current = { conversationId, messageIds };
    if (
      !previous ||
      previous.conversationId !== conversationId ||
      !historyVisible ||
      !historyPositionedRef.current ||
      restoringHistoryRef.current
    ) {
      return;
    }

    const node = historyRef.current;
    if (historyAtBottomRef.current && node) {
      const frame = window.requestAnimationFrame(() => {
        node.scrollTo({ behavior: "auto", top: node.scrollHeight });
      });
      return () => window.cancelAnimationFrame(frame);
    }

    const addedCount = [...messageIds].filter(
      (messageId) => !previous.messageIds.has(messageId),
    ).length;
    if (addedCount) {
      const frame = window.requestAnimationFrame(() =>
        setNewMessageCount((count) => count + addedCount),
      );
      return () => window.cancelAnimationFrame(frame);
    }
  }, [activeConversation?.id, currentUserId, historyVisible, timeline]);

  useLayoutEffect(() => {
    const anchor = historyScrollAnchorRef.current;
    const node = historyRef.current;
    if (!anchor || !node) return;
    if (anchor.conversationId !== activeConversation?.id) {
      historyScrollAnchorRef.current = null;
      restoringHistoryRef.current = false;
      return;
    }
    historyScrollAnchorRef.current = null;
    const anchorElement = anchor.entryId
      ? Array.from(
          node.querySelectorAll<HTMLElement>(
            "[data-message-id], [data-event-id]",
          ),
        ).find(
          (entry) =>
            entry.dataset.messageId === anchor.entryId ||
            entry.dataset.eventId === anchor.entryId,
        )
      : null;
    if (anchorElement && anchor.entryTop !== undefined) {
      node.scrollTop +=
        anchorElement.getBoundingClientRect().top - anchor.entryTop;
    } else {
      node.scrollTop =
        anchor.scrollTop + (node.scrollHeight - anchor.scrollHeight);
    }
    const timer = window.setTimeout(() => {
      restoringHistoryRef.current = false;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeConversation?.id, historyAnchorVersion]);

  useEffect(() => {
    if (!highlightedMessageId) return;
    const target = messageRefs.current[highlightedMessageId];
    if (!target) return;
    target.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "center",
    });
    historyPositionedRef.current = true;
    setHistoryPositioned(true);
    const timeout = window.setTimeout(() => setHighlightedMessageId(""), 2200);
    return () => window.clearTimeout(timeout);
  }, [highlightedMessageId, timeline.length]);

  useEffect(() => {
    if (
      !activeConversation?.id ||
      activatedConversationId !== activeConversation.id ||
      !latestEntryId ||
      !latestEntryKind ||
      !documentVisible ||
      document.visibilityState !== "visible" ||
      !historyAtBottom ||
      !historyPositioned ||
      detailsOpen ||
      highlightedMessageId ||
      (isMobileViewport && !mobileDetailOpen)
    ) {
      return;
    }
    let stopped = false;
    let retryTimer: number | null = null;
    let retryCount = 0;
    const markRead = async () => {
      try {
        const result = await markConversationReadAction(
          activeConversation.id,
          latestEntryId,
          latestEntryKind,
        );
        if (result.error) throw new Error(result.error);
        if (stopped) return;
        setSyncedConversations((current) =>
          current.map((conversation) =>
            conversation.id === activeConversation.id &&
            !hasNewerPersistedEntry(conversation, latestEntryId, latestEntryKind)
              ? { ...conversation, unreadCount: 0 }
              : conversation,
          ),
        );
        window.dispatchEvent(new Event("ptahx-unread-refresh"));
      } catch {
        if (!stopped && retryCount < 3) {
          const retryDelay = 5000 * 2 ** retryCount;
          retryCount += 1;
          retryTimer = window.setTimeout(() => void markRead(), retryDelay);
        }
      }
    };
    void markRead();
    return () => {
      stopped = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [
    activatedConversationId,
    activeConversation?.id,
    documentVisible,
    detailsOpen,
    highlightedMessageId,
    historyAtBottom,
    historyPositioned,
    isMobileViewport,
    latestEntryId,
    latestEntryKind,
    mobileDetailOpen,
  ]);

  const openMobileConversation = async (conversationId: string) => {
    const requestId = ++conversationOpenRequestRef.current;
    // Opening a thread is an interaction: keep degraded polling responsive.
    markInteraction();
    const needsHistory =
      !fullHistoryConversationIdsRef.current.has(conversationId);
    const previousActiveId = activeIdRef.current;
    const previousActivatedId = activatedConversationId;
    const previousMobileDetailOpen = mobileDetailOpenRef.current;
    // Immediate acknowledgement.
    //
    // Selecting the conversation used to happen only AFTER the history fetch
    // resolved, so tapping a conversation whose history was not yet cached
    // produced no visual response at all for the duration of the round trip:
    // measured at ~1950ms uncached versus ~149ms cached in production mode.
    //
    // Selection is presentation only. The fetch below remains authoritative:
    // it still removes the conversation when the server does not authorize it,
    // and the `requestId` guard still discards superseded opens.
    if (needsHistory) {
      setActiveId(conversationId);
      setActivatedConversationId(conversationId);
      setHistoryPositioned(false);
      setHistoryAtBottom(false);
      historyPositionedRef.current = false;
      historyAtBottomRef.current = false;
      // On mobile the destination itself is the acknowledgement, so open the
      // immersive view now and let the awaited history stream into it. The
      // history entry is still pushed once below, guarded by `mobileDetailOpen`.
      if (isMobileViewport) {
        document.documentElement.classList.add(
          "ptahx-mobile-conversation-active",
        );
        setMobileDetailOpen(true);
      }

      // Undoes the optimistic acknowledgement when the open does not succeed,
      // so an unauthorized or failed conversation never remains on screen.
      const revertAcknowledgement = () => {
        setActiveId(previousActiveId);
        setActivatedConversationId(previousActivatedId);
        if (isMobileViewport && !previousMobileDetailOpen) {
          document.documentElement.classList.remove(
            "ptahx-mobile-conversation-active",
          );
          setMobileDetailOpen(false);
        }
      };

      conversationOpenAbortRef.current?.abort();
      const controller = new AbortController();
      conversationOpenAbortRef.current = controller;
      try {
        const response = await fetch(
          `/api/messages/sync?conversationId=${encodeURIComponent(conversationId)}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (requestId !== conversationOpenRequestRef.current) return;
        if (!response.ok) {
          revertAcknowledgement();
          setSyncedConversations((current) =>
            current.filter(
              (conversation) => conversation.id !== conversationId,
            ),
          );
          return;
        }
        const incoming = parseConversationStreamEnvelope(await response.json());
        if (requestId !== conversationOpenRequestRef.current) return;
        if (
          !incoming ||
          !incoming.conversations.some(
            (conversation) => conversation.id === conversationId,
          )
        ) {
          revertAcknowledgement();
          setSyncedConversations((current) =>
            current.filter(
              (conversation) => conversation.id !== conversationId,
            ),
          );
          return;
        }
        fullHistoryConversationIdsRef.current.add(conversationId);
        if (incoming.mutationCursor) {
          mutationCursorsRef.current[conversationId] = incoming.mutationCursor;
        }
        if (incoming.conversationList) {
          setOlderConversationCursor(incoming.conversationList.nextCursor);
        }
        setSyncedConversations((current) =>
          mergeWorkspaceConversationSnapshots(
            current,
            incoming.conversations,
            incoming.messageMutations,
            activeIdRef.current,
            incoming.conversationList,
            highlightMessageId,
            highlightEventId,
          ),
        );
      } catch (error) {
        // A superseded request is not a failure: opening another conversation
        // aborts this one on purpose, and the id guard below already covers
        // that case. Named explicitly so the intent survives future edits.
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        if (requestId !== conversationOpenRequestRef.current) return;
        revertAcknowledgement();
        toast({
          description: "Please try again.",
          title: "Unable to open this conversation",
          tone: "error",
        });
        return;
      }
    }

    if (requestId !== conversationOpenRequestRef.current) return;

    setSyncedConversations((current) =>
      current.map((conversation) =>
        conversation.id === conversationId
          ? conversation
          : {
              ...conversation,
              events: conversation.events?.slice(-1),
              messages: conversation.messages.slice(-1),
            },
      ),
    );
    setOpenActionMenuMessageId("");
    setDealOfferOpen(false);
    setDealRoomOpen(false);
    pendingLatestPositionRef.current = conversationId;
    historyPositionedRef.current = false;
    historyAtBottomRef.current = false;
    setHistoryPositioned(false);
    setHistoryAtBottom(false);
    setNewMessageCount(0);
    setDetailsOpen(false);
    setReplyTarget(null);
    setSendError("");
    setActivatedConversationId(conversationId);
    const mobile =
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(max-width: 1023px)").matches;
    if (mobile && !backHref && !mobileDetailOpen) {
      window.history.pushState(
        {
          ...window.history.state,
          ptahxMessagesConversationId: conversationId,
        },
        "",
        window.location.href,
      );
      inlineDetailHistoryRef.current = true;
    }
    setActiveId(conversationId);
    if (mobile) {
      document.documentElement.classList.add("ptahx-mobile-conversation-active");
      setMobileDetailOpen(true);
    }
  };

  const closeMobileConversation = () => {
    conversationOpenRequestRef.current += 1;
    setOpenActionMenuMessageId("");
    setDetailsOpen(false);
    setActivatedConversationId("");
    if (inlineDetailHistoryRef.current) {
      inlineDetailHistoryRef.current = false;
      setMobileDetailOpen(false);
      window.history.back();
      window.requestAnimationFrame(() => {
        conversationButtonRefs.current[activeId]?.focus();
      });
      return;
    }
    setMobileDetailOpen(false);
  };

  const stopTyping = useCallback((conversationId: string) => {
    const wasTyping = typingLastSentAtRef.current !== 0;
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    typingLastSentAtRef.current = 0;
    if (wasTyping) void setConversationTypingAction(conversationId, false);
  }, []);

  const updateTyping = useCallback((conversationId: string, value: string) => {
    if (!value.trim()) {
      stopTyping(conversationId);
      return;
    }
    const now = Date.now();
    if (now - typingLastSentAtRef.current >= 2_000) {
      typingLastSentAtRef.current = now;
      void setConversationTypingAction(conversationId, true);
    }
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
    }
    typingStopTimerRef.current = window.setTimeout(() => {
      typingStopTimerRef.current = null;
      typingLastSentAtRef.current = 0;
      void setConversationTypingAction(conversationId, false);
    }, 2_500);
  }, [stopTyping]);

  useEffect(() => {
    const conversationId = activeConversation?.id;
    return () => {
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      if (conversationId && typingLastSentAtRef.current !== 0) {
        typingLastSentAtRef.current = 0;
        void setConversationTypingAction(conversationId, false);
      }
    };
  }, [activeConversation?.id]);

  const sendMessage = (event?: FormEvent) => {
    event?.preventDefault();
    if (!draft.trim() || !activeConversation) return;
    // Sending marks the thread active, so a degraded session reconciles at the
    // responsive interval instead of the backed-off one.
    markInteraction();
    if (isDealComposerTrigger(draft) && !isComposingRef.current) {
      stopTyping(activeConversation.id);
      setDealRoomOpen(true);
      const conversationId = activeConversation.id;
      setDrafts((current) => ({ ...current, [conversationId]: "" }));
      persistDraft(draftStorageKey, conversationId, "");
      // A command is never a normal sent message.
      return;
    }

    const body = draft.trim();
    const conversationId = activeConversation.id;
    const originalReplyTarget = replyTarget;
    const localReply = originalReplyTarget
      ? toReplyPreview(originalReplyTarget)
      : null;
    setSendError("");
    setDrafts((value) => ({ ...value, [conversationId]: "" }));
    persistDraft(draftStorageKey, conversationId, "");
    setReplyTarget(null);
    dispatchMessage({ body, conversationId, replyPreview: localReply });
    stopTyping(conversationId);
  };

  /**
   * Sends an optimistic message and reconciles it against the server result.
   *
   * The optimistic bubble is retained until the authoritative message is
   * observed in a snapshot, rather than being dropped as soon as the action
   * resolves - removing it early leaves a visible gap until the next stream
   * tick delivers the real message.
   *
   * On failure the bubble is kept and marked `failed` so the text is not lost
   * and the send can be retried in place.
   */
  const dispatchMessage = ({
    body,
    conversationId,
    replyPreview,
    retryOfId,
  }: {
    body: string;
    conversationId: string;
    replyPreview: ReplyPreview | null;
    retryOfId?: string;
  }) => {
    const messageId = retryOfId ?? createLocalMessageId();
    pendingLatestPositionRef.current = conversationId;
    historyPositionedRef.current = false;
    historyAtBottomRef.current = false;
    setHistoryPositioned(false);
    setHistoryAtBottom(false);
    setActivatedConversationId(conversationId);

    const message: WorkspaceMessage = {
      body,
      createdAt: new Date().toISOString(),
      id: messageId,
      replyTo: replyPreview,
      senderId: currentUserId,
      senderName: "You",
      status: "sending",
    };

    setLocalMessages((value) => {
      const existing = value[conversationId] ?? [];
      // A retry re-sends an existing bubble in place; a fresh send appends.
      const next = existing.some((entry) => entry.id === messageId)
        ? existing.map((entry) => (entry.id === messageId ? message : entry))
        : [...existing, message];
      return { ...value, [conversationId]: next };
    });

    startTransition(async () => {
      let result: Awaited<ReturnType<typeof sendMessageAction>>;
      try {
        result = await sendMessageAction(
          conversationId,
          body,
          replyPreview?.id ?? null,
        );
      } catch {
        result = { error: "Unable to send this message. Please try again." };
      }
      if (result.error) {
        // Keep the bubble so the text is preserved and can be retried in
        // place. The draft box is deliberately not repopulated - doing both
        // would show the same message twice.
        setLocalMessages((value) => ({
          ...value,
          [conversationId]: (value[conversationId] ?? []).map((entry) =>
            entry.id === messageId
              ? { ...entry, status: "failed" as const }
              : entry,
          ),
        }));
        if (activeIdRef.current === conversationId) {
          setSendError(result.error);
        } else {
          toast({
            description: result.error,
            title: "Message not sent",
            tone: "error",
          });
        }
      } else {
        // Record the authoritative id so the optimistic copy can be dropped
        // once the real message arrives in a snapshot. Without a returned id
        // (for example a server-side duplicate) fall back to matching on the
        // body, which the reconciliation effect also handles.
        setLocalMessages((value) => ({
          ...value,
          [conversationId]: (value[conversationId] ?? []).map((entry) =>
            entry.id === messageId
              ? {
                  ...entry,
                  confirmedId: result.messageId ?? null,
                  status: "sent" as const,
                }
              : entry,
          ),
        }));
        window.dispatchEvent(new Event("ptahx-unread-refresh"));
      }
    });
  };

  const uploadPhoto = async (file: File, conversationId: string) => {
    if (imageUploading) return;
    if (areImageUploadsPaused()) {
      setSendError(IMAGE_UPLOADS_PAUSED_MESSAGE);
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size < 1 || file.size > 5 * 1024 * 1024) {
      setSendError("Choose a JPEG, PNG or WebP photo smaller than 5 MB.");
      return;
    }
    setImageUploading(true);
    setSendError("");
    markInteraction();
    try {
      const data = new FormData();
      data.set("conversationId", conversationId);
      data.set("image", file);
      const response = await fetch("/api/messages/images", {
        method: "POST",
        body: data,
      });
      const result = (await response.json()) as {
        error?: string;
        messageId?: string;
        image?: { id: string; filename: string; url: string };
      };
      if (!response.ok || !result.messageId || !result.image) {
        throw new Error(result.error ?? "Photo upload failed.");
      }
      const optimistic: WorkspaceMessage = {
        id: createLocalMessageId(),
        confirmedId: result.messageId,
        body: "Photo",
        attachments: [result.image],
        createdAt: new Date().toISOString(),
        senderId: currentUserId,
        senderName: "You",
        status: "sent",
      };
      setLocalMessages((current) => ({
        ...current,
        [conversationId]: [...(current[conversationId] ?? []), optimistic],
      }));
      window.dispatchEvent(new Event("ptahx-unread-refresh"));
      setLiveConnectionVersion((current) => current + 1);
      toast({ title: "Photo sent", tone: "success" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Photo upload failed.";
      if (activeIdRef.current === conversationId) setSendError(message);
      toast({ title: "Photo not sent", description: message, tone: "error" });
    } finally {
      setImageUploading(false);
    }
  };

  const startEditing = (message: WorkspaceMessage) => {
    setEditingMessageId(message.id);
    setEditDraft(message.body);
    setEditError("");
  };

  const startReply = (message: WorkspaceMessage) => {
    setReplyTarget(message);
    composerRef.current?.focus();
  };

  const retryFailedMessage = (message: WorkspaceMessage) => {
    setSendError("");
    dispatchMessage({
      body: message.body,
      conversationId: activeIdRef.current,
      replyPreview: message.replyTo ?? null,
      retryOfId: message.id,
    });
  };

  const discardFailedMessage = (message: WorkspaceMessage) => {
    const conversationId = activeIdRef.current;
    setSendError("");
    setLocalMessages((value) => ({
      ...value,
      [conversationId]: (value[conversationId] ?? []).filter(
        (entry) => entry.id !== message.id,
      ),
    }));
  };

  const addSubmittedProposalEvent = (
    conversationEvent: WorkspaceConversationEvent,
  ) => {
    const conversationId = activeConversation?.id;
    if (!conversationId) return;
    setSyncedConversations((current) =>
      current.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              dealOffer: undefined,
              events: mergeWorkspaceEvents(conversation.events, [
                conversationEvent,
              ]),
              lastMessage: "Proposal version submitted",
              timestamp: conversationEvent.createdAt,
            }
          : conversation,
      ),
    );
    if (isDealComposerTrigger(draft)) {
      setDrafts((current) => ({ ...current, [conversationId]: "" }));
      persistDraft(draftStorageKey, conversationId, "");
    }
    pendingLatestPositionRef.current = conversationId;
    historyPositionedRef.current = false;
    historyAtBottomRef.current = false;
    setHistoryPositioned(false);
    setHistoryAtBottom(false);
    toast({ title: "Proposal submitted", tone: "success" });
  };

  const cancelEditing = () => {
    setEditingMessageId("");
    setEditDraft("");
    setEditError("");
  };

  const saveEdit = (message: WorkspaceMessage) => {
    if (!editDraft.trim() || isEditPending) return;
    startEditTransition(async () => {
      let result: Awaited<ReturnType<typeof editMessageAction>>;
      try {
        result = await editMessageAction(message.id, editDraft);
      } catch {
        result = { error: "Unable to update this message. Please try again." };
      }
      if (editingMessageIdRef.current !== message.id) return;
      if (result.error) {
        setEditError(result.error);
        return;
      }
      const editedAt = new Date().toISOString();
      setSyncedConversations((current) =>
        current.map((conversation) => ({
          ...conversation,
          messages: conversation.messages.map((candidate) =>
            candidate.id === message.id
              ? { ...candidate, body: editDraft.trim(), editedAt }
              : candidate,
          ),
        })),
      );
      cancelEditing();
      toast({ title: "Message updated", tone: "success" });
    });
  };

  const jumpToLatest = () => {
    const node = historyRef.current;
    if (!node) return;
    const conversationId = activeConversation?.id;
    if (conversationId) {
      pendingLatestPositionRef.current = conversationId;
    }
    historyPositionedRef.current = true;
    historyAtBottomRef.current = true;
    setHistoryPositioned(true);
    setHistoryAtBottom(true);
    setNewMessageCount(0);
    node.scrollTo({
      behavior: "auto",
      top: node.scrollHeight,
    });
    node.scrollTop = node.scrollHeight;
    window.requestAnimationFrame(() => {
      node.scrollTop = node.scrollHeight;
      if (pendingLatestPositionRef.current === conversationId) {
        pendingLatestPositionRef.current = "";
      }
    });
    node.focus({ preventScroll: true });
  };

  const jumpToMessage = (messageId: string) => {
    const target = messageRefs.current[messageId];
    if (!target) {
      toast({
        description: "Refresh the conversation to load more context.",
        title: "Original message is outside the loaded history",
        tone: "error",
      });
      return;
    }
    setHistoryAtBottom(false);
    setHighlightedMessageId(messageId);
  };

  const deleteMessage = async (message: WorkspaceMessage) => {
    const approved = await confirm({
      confirmLabel: "Remove message",
      description:
        "A tombstone will remain in the conversation. The original content is retained for safety, reporting, and audit history.",
      title: "Remove this message for everyone?",
      tone: "danger",
    });
    if (!approved) return;
    let result: Awaited<ReturnType<typeof deleteMessageAction>>;
    try {
      result = await deleteMessageAction(message.id);
    } catch {
      result = { error: "Unable to remove this message. Please try again." };
    }
    if (result.error) {
      setSendError(result.error);
      return;
    }
    const deletedAt = new Date().toISOString();
    setSyncedConversations((current) =>
      current.map((conversation) => ({
        ...conversation,
        messages: conversation.messages.map((candidate) =>
          candidate.id === message.id ? { ...candidate, deletedAt } : candidate,
        ),
      })),
    );
    toast({ title: "Message removed", tone: "success" });
  };

  const removeConversation = async () => {
    if (!activeConversation) return;
    const conversationId = activeConversation.id;
    const approved = await confirm({
      confirmLabel: "Remove chat",
      description:
        "This only hides the chat from your list. It remains available to other participants and can return after a new message.",
      title: "Remove chat from your list?",
      tone: "danger",
    });
    if (!approved) return;
    let result: Awaited<ReturnType<typeof removeConversationForMeAction>>;
    try {
      result = await removeConversationForMeAction(conversationId);
    } catch {
      result = { error: "Unable to remove this chat. Please try again." };
    }
    if (result.error) {
      toast({
        description: result.error,
        title: "Could not remove this chat",
        tone: "error",
      });
      return;
    }
    setSyncedConversations((current) =>
      current.filter((conversation) => conversation.id !== conversationId),
    );
    persistDraft(draftStorageKey, conversationId, "");
    setActivatedConversationId("");
    setActiveId((current) => (current === conversationId ? "" : current));
    setDetailsOpen(false);
    toast({ title: "Chat removed from your list", tone: "success" });
    if (inlineDetailHistoryRef.current) {
      inlineDetailHistoryRef.current = false;
      window.history.back();
    }
    setMobileDetailOpen(false);
  };

  if (!syncedConversations.length) {
    return (
      <section className="grid min-h-[58dvh] place-items-center bg-[color:var(--px-surface)] p-8 text-center">
        <div className="max-w-md">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]">
            <ShieldCheck size={24} />
          </div>
          <h1 className="mt-5 text-2xl font-black text-[color:var(--px-text)]">
            No conversations yet
          </h1>
          <p className="mt-3 text-sm leading-6 text-[color:var(--px-text-muted)]">
            Conversations open after accepted connections or approved
            opportunity workflows.
          </p>
          <Link href="/app/connections?tab=discover" className="mt-4 inline-flex min-h-11 items-center gap-2 font-semibold text-[color:var(--px-primary-ink)]"><MessageSquarePlus aria-hidden size={20} />Find people to message</Link>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Message workspace"
      className="message-workspace relative grid h-[calc(100dvh-9rem)] min-h-0 max-w-full overflow-hidden bg-[color:var(--px-surface)] sm:h-[min(780px,calc(100dvh-7rem))] lg:grid-cols-[330px_minmax(0,1fr)] 2xl:grid-cols-[330px_minmax(0,1fr)_320px]"
      data-mobile-view={mobileDetailOpen ? "conversation" : "list"}
    >
      <aside
        aria-label="Conversation list"
        className={`${mobileDetailOpen ? "hidden lg:flex" : "flex"} relative min-h-0 flex-col lg:border-r border-[color:var(--px-border)] bg-[color:var(--px-surface)]`}
      >
        <div className="shrink-0 border-b border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-4 pt-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight text-[color:var(--px-text)]">Messages</h1>
            </div>
            <span
              role="status" className={`flex shrink-0 items-center gap-1.5 text-xs font-medium ${
                liveState === "live"
                  ? "text-emerald-700 dark:text-emerald-300"
                  : "text-[color:var(--px-text-muted)]"
              }`}
            >
              <span aria-hidden className={`size-2 rounded-full ${liveState === "live" ? "bg-emerald-500" : "bg-amber-500"}`} />
              {liveState === "live"
                ? "Live"
                : liveState === "connecting"
                  ? "Connecting"
                  : "Reconnecting"}
            </span>
            {backHref ? (
              <Link
                className="min-h-11 inline-flex items-center px-2 text-xs font-bold text-[color:var(--px-primary-ink)] focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                href={backHref}
              >
                Back
              </Link>
            ) : null}
            <Link aria-label="Find people to message" data-tour="chat-find-people" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 px-2 text-sm font-semibold text-[color:var(--px-primary-ink)] focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]" href="/app/connections?tab=discover"><MessageSquarePlus aria-hidden size={20} /><span className="sr-only sm:not-sr-only">New chat</span></Link>
          </div>
          <label data-tour="chat-search" className="mt-3 flex min-h-11 items-center gap-3 rounded-lg bg-[color:var(--px-muted)] px-3 focus-within:ring-2 focus-within:ring-[color:var(--px-focus)]">
            <Search aria-hidden size={19} className="text-[color:var(--px-text-muted)]" />
            <span className="sr-only">Search conversations</span>
            <input
              className="min-w-0 flex-1 bg-transparent text-sm font-medium text-[color:var(--px-text)] outline-none placeholder:text-[color:var(--px-text-muted)]"
              onChange={(event) => {
                setConversationQuery(event.target.value);
                writeChatStorage(
                  queryStorageKey,
                  event.target.value,
                );
              }}
              placeholder="Search people or conversations"
              type="search"
              value={conversationQuery}
            />
          </label>
          <div
            aria-label="Conversation filters"
            className="mt-2 flex gap-2"
            role="group"
          >
            {(["all", "unread", "deals"] as const).map((filter) => (
              <button
                aria-pressed={conversationFilter === filter}
                className={`min-h-11 flex-1 border-b-2 px-2 text-sm font-semibold capitalize transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${
                  conversationFilter === filter
                    ? "border-[color:var(--px-primary)] text-[color:var(--px-primary-ink)]"
                    : "border-transparent text-[color:var(--px-text-muted)] hover:text-[color:var(--px-text)]"
                }`}
                key={filter}
                onClick={() => {
                  setConversationFilter(filter);
                  writeChatStorage(filterStorageKey, filter);
                }}
                type="button"
              >
                {filter}
              </button>
            ))}
          </div>
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[color:var(--px-surface)]"
          data-conversation-list-scroll="true"
          ref={listRef}
        >
          <div className="flex items-center justify-between gap-2 px-4 py-2">
            <p className="text-xs font-semibold text-[color:var(--px-text-muted)]">
              {conversationFilter === "all" ? "Recent conversations" : conversationFilter === "unread" ? "Unread messages" : "Deal conversations"}
            </p>
            <span className="text-xs font-medium text-[color:var(--px-text-muted)]">
              {visibleConversations.length}
            </span>
          </div>
          {visibleConversations.map((conversation) => {
            const active = conversation.id === activeConversation?.id;
            return (
              <div
                className={`flex min-h-[76px] w-full min-w-0 items-center gap-3 border-b border-[color:var(--px-border)] px-4 py-3 text-left transition-colors ${
                  active
                    ? "lg:bg-[color:var(--px-primary-soft)] hover:bg-[color:var(--px-hover)]"
                    : "hover:bg-[color:var(--px-hover)]"
                }`}
                data-conversation-id={conversation.id}
                key={conversation.id}
              >
                {conversation.participantUsername ? (
                  <Link
                    aria-label={`View ${conversation.participantName} profile`}
                    className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                    href={`/u/${encodeURIComponent(conversation.participantUsername)}`}
                  >
                    <Avatar
                      imageUrl={conversation.participantImageUrl}
                      name={conversation.participantName}
                      presence={conversation.participantPresence}
                    />
                  </Link>
                ) : (
                  <Avatar
                    imageUrl={conversation.participantImageUrl}
                    name={conversation.participantName}
                    presence={conversation.participantPresence}
                  />
                )}
                <button
                  aria-current={active ? "true" : undefined}
                  aria-label={`Open conversation with ${conversation.participantName}`}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                  onClick={() => void openMobileConversation(conversation.id)}
                  ref={(node) => {
                    conversationButtonRefs.current[conversation.id] = node;
                  }}
                  type="button"
                >
                  <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[14px] font-black text-[color:var(--px-text)]">
                      {conversation.participantName}
                    </p>
                    <span className="shrink-0 text-[11px] font-bold text-[color:var(--px-text-muted)]">
                      {formatConversationTime(
                        conversation.timestamp,
                        useBrowserFormatting,
                      )}
                    </span>
                  </div>
                  {conversation.opportunityTitle || (conversation.context && conversation.context !== "Professional conversation") ? (
                    <p className="mt-0.5 truncate text-[11px] font-semibold text-[color:var(--px-primary-ink)]">
                      {conversation.opportunityTitle ?? conversation.context}
                    </p>
                  ) : null}
                  {conversation.deal ? (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-300/60 bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                      <LockKeyhole aria-hidden size={12} />
                      Deal record
                    </span>
                  ) : null}
                  <p className="mt-1 line-clamp-1 text-[13px] leading-5 text-[color:var(--px-text-muted)]">
                    {drafts[conversation.id]?.trim() ? (
                      <>
                        <span className="font-black text-[color:var(--px-error)]">
                          Draft:{" "}
                        </span>
                        {drafts[conversation.id]}
                      </>
                    ) : (
                      (conversation.lastMessage ?? "No messages yet.")
                    )}
                  </p>
                </div>
                {conversation.unreadCount ? (
                  <span
                    aria-label={`${conversation.unreadCount} unread message${conversation.unreadCount === 1 ? "" : "s"}`}
                    className="grid h-6 min-w-6 place-items-center rounded-full bg-emerald-700 px-1.5 text-[11px] font-black text-white shadow-sm dark:bg-emerald-600"
                  >
                    {conversation.unreadCount > 99
                      ? "99+"
                      : conversation.unreadCount}
                  </span>
                ) : null}
                </button>
              </div>
            );
          })}
          {!visibleConversations.length ? (
            <div className="grid min-h-40 place-items-center p-5 text-center">
              <div>
                <Search
                  className="mx-auto text-[color:var(--px-text-muted)]"
                  size={20}
                />
                <p className="mt-2 text-sm font-black text-[color:var(--px-text)]">
                  No conversations found
                </p>
                <p className="mt-1 text-xs leading-5 text-[color:var(--px-text-muted)]">
                  Try another search or filter.
                </p>
              </div>
            </div>
          ) : null}
          {olderConversationCursor ? (
            <button
              className="mt-3 w-full rounded-xl border border-[color:var(--px-border)] px-3 py-2 text-xs font-black text-[color:var(--px-primary-ink)] transition hover:bg-[color:var(--px-primary-soft)] disabled:cursor-wait disabled:opacity-60"
              disabled={isOlderConversationsPending}
              onClick={loadOlderConversations}
              type="button"
            >
              {isOlderConversationsPending
                ? "Loading older conversations..."
                : "Load older conversations"}
            </button>
          ) : null}
        </div>
      </aside>

      {activeConversation ? (
        <section
          aria-label="Active conversation"
          className={`${mobileDetailOpen ? "flex" : "hidden lg:flex"} relative min-w-0 min-h-0 flex-col bg-[#f7f7f6] dark:bg-[#111111]`}
        >
          <div
            className="message-conversation-header flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-2 outline-none sm:gap-3 sm:px-4"
            ref={conversationHeaderRef}
            tabIndex={-1}
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {backHref ? (
                <Link
                  aria-label="Back to conversations"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] lg:hidden"
                  href={backHref}
                >
                  <ArrowLeft aria-hidden size={19} />
                </Link>
              ) : (
                <button
                  aria-label="Back to conversations"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] lg:hidden"
                  onClick={closeMobileConversation}
                  type="button"
                >
                  <ArrowLeft aria-hidden size={19} />
                </button>
              )}
              <div className="flex min-w-0 items-center gap-3 overflow-hidden">
                {activeConversation.participantUsername ? (
                  <Link
                    aria-label={`View ${activeConversation.participantName} profile`}
                    className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                    href={`/u/${encodeURIComponent(activeConversation.participantUsername)}`}
                  >
                    <Avatar
                      imageUrl={activeConversation.participantImageUrl}
                      name={activeConversation.participantName}
                      presence={activeConversation.participantPresence}
                    />
                  </Link>
                ) : (
                  <Avatar
                    imageUrl={activeConversation.participantImageUrl}
                    name={activeConversation.participantName}
                    presence={activeConversation.participantPresence}
                  />
                )}
                <div className="min-w-0 overflow-hidden">
                  {activeConversation.participantUsername ? (
                    <Link
                      className="block truncate rounded-sm text-left text-sm font-black text-[color:var(--px-text)] hover:text-[color:var(--px-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                      href={`/u/${encodeURIComponent(activeConversation.participantUsername)}`}
                    >
                      {activeConversation.participantName}
                    </Link>
                  ) : (
                    <p className="truncate text-sm font-black text-[color:var(--px-text)]">
                      {activeConversation.participantName}
                    </p>
                  )}
                  <span className="block truncate text-xs text-[color:var(--px-text-muted)]">
                    <TypingPresence
                      key={`${activeConversation.id}:${activeConversation.participantIsTyping}:${activeConversation.participantTypingUntil ?? ""}`}
                      typing={activeConversation.participantIsTyping === true}
                      until={activeConversation.participantTypingUntil}
                      fallback={presenceLabel(activeConversation.participantPresence) ??
                        activeConversation.participantRole ??
                        activeConversation.opportunityTitle ??
                        "PtahX conversation"}
                    />
                  </span>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
              {userRoles !== undefined ? (
                <FeatureDirectory
                  closeLabel="Hide app navigation"
                  description="Move around PtahX without leaving or reloading this conversation."
                  onOpenChange={preserveHistoryAcrossAppNavigation}
                  title="App navigation"
                  userRoles={userRoles}
                >
                  <button
                    aria-label="Show app navigation"
                    className="grid h-11 w-11 place-items-center rounded-full text-[color:var(--px-primary-ink)] hover:bg-[color:var(--px-primary-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] lg:hidden"
                    type="button"
                  >
                    <Menu aria-hidden size={19} />
                  </button>
                </FeatureDirectory>
              ) : null}
              <button
                aria-label="Open conversation details"
                className="grid h-11 w-11 place-items-center rounded-full text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                onClick={() => setDetailsOpen(true)}
                type="button"
              >
                <Info aria-hidden size={18} />
              </button>
            </div>
          </div>

          <div className="relative min-h-0 flex-1">
            <div
              aria-label="Message history"
              aria-live="off"
              className="bg-dot-pattern h-full overflow-y-auto overscroll-contain p-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--px-focus)] sm:p-5"
              data-history-positioned={historyPositioned}
              onFocusCapture={() =>
                setActivatedConversationId(activeConversation.id)
              }
              onPointerDown={() =>
                setActivatedConversationId(activeConversation.id)
              }
              ref={historyRef}
              role="log"
              tabIndex={-1}
            >
              <div className="mx-auto flex max-w-3xl flex-col gap-3">
                {activeConversation.olderMessagesCursor ? (
                  <button
                    className="self-center rounded-full border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-4 py-2 text-xs font-black text-[color:var(--px-primary-ink)] shadow-sm transition hover:bg-[color:var(--px-primary-soft)] disabled:cursor-wait disabled:opacity-60"
                    disabled={isOlderPending}
                    onClick={loadOlderMessages}
                    type="button"
                  >
                    {isOlderPending
                      ? "Loading older messages..."
                      : "Load older messages"}
                  </button>
                ) : null}
                <div className="rounded-2xl border border-[#efdcac] bg-[#fff6df] p-3 text-[#4c3a12] shadow-sm dark:border-amber-500/40 dark:bg-[#3b311b] dark:text-amber-100 sm:p-4">
                  <div className="flex items-center gap-2 text-[#80570b] dark:text-amber-200">
                    <ShieldCheck aria-hidden size={16} />
                    <p className="text-xs font-bold uppercase tracking-wide">
                      Keep a clear record
                    </p>
                  </div>
                  <p className="mt-1 text-sm font-bold text-[#4c3a12] dark:text-amber-100">
                    {activeConversation.opportunityTitle ??
                      activeConversation.context ??
                      "Professional conversation"}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-[#594a30] dark:text-amber-100">
                    Messages are stored to support your conversation history and safety.
                    End-to-end encryption is not currently available.{" "}
                    <Link
                      className="font-bold text-[#614207] underline hover:text-[#352300] dark:text-amber-100 dark:hover:text-white"
                      href="/trust-safety"
                    >
                      Trust & Safety
                    </Link>
                  </p>
                </div>

                {activeConversation.deal ? (
                  <DealSummaryCard
                    deal={activeConversation.deal}
                    href={activeConversation.dealHref}
                    useBrowserFormatting={useBrowserFormatting}
                  />
                ) : null}

                {timeline.map((entry, index) => (
                  <Fragment key={`${entry.kind}:${entry.id}`}>
                    {entry.kind === "message" &&
                    entry.message.id ===
                      activeConversation.initialUnreadMessageId ? (
                      <div
                        aria-label="New messages"
                        className="flex items-center gap-3 py-1 text-xs font-black uppercase tracking-[0.16em] text-[color:var(--px-primary-ink)]"
                        role="separator"
                      >
                        <span className="h-px flex-1 bg-[color:var(--px-primary)] opacity-40" />
                        <span>New messages</span>
                        <span className="h-px flex-1 bg-[color:var(--px-primary)] opacity-40" />
                      </div>
                    ) : null}
                    {shouldShowDateSeparator(
                      timeline[index - 1]?.createdAt,
                      entry.createdAt,
                      useBrowserFormatting,
                    ) ? (
                      <DateSeparator
                        useBrowserFormatting={useBrowserFormatting}
                        value={entry.createdAt}
                      />
                    ) : null}
                    {entry.kind === "message" ? (
                      <MessageBubble
                        conversationId={activeConversation.id}
                        currentUserId={currentUserId}
                        editingMessageId={editingMessageId}
                        editDraft={editDraft}
                        editError={editError}
                        highlighted={highlightedMessageId === entry.message.id}
                        isEditPending={isEditPending}
                        jumpToMessage={jumpToMessage}
                        message={entry.message}
                        onCancelEdit={cancelEditing}
                        onChangeEdit={setEditDraft}
                        onCloseActionMenu={closeActionMenu}
                        onDelete={() => void deleteMessage(entry.message)}
                        onDiscardFailed={discardFailedMessage}
                        onReply={() => startReply(entry.message)}
                        onRetry={retryFailedMessage}
                        onSaveEdit={saveEdit}
                        onStartEdit={startEditing}
                        onToggleActionMenu={toggleActionMenu}
                        openActionMenu={
                          openActionMenuMessageId === entry.message.id
                        }
                        refCallback={(node) => {
                          messageRefs.current[entry.message.id] = node;
                        }}
                        useBrowserFormatting={useBrowserFormatting}
                      />
                    ) : (
                      <ConversationEventCard
                        event={entry.conversationEvent}
                        canRespond={!activeConversation.dealHref && [...(activeConversation.events ?? [])].filter(event => event.type.startsWith("PROPOSAL_")).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))[0]?.id === entry.conversationEvent.id}
                        highlighted={
                          highlightedMessageId === entry.conversationEvent.id
                        }
                        refCallback={(node) => {
                          messageRefs.current[entry.conversationEvent.id] =
                            node;
                        }}
                        useBrowserFormatting={useBrowserFormatting}
                      />
                    )}
                  </Fragment>
                ))}
              </div>
            </div>
            {historyVisible &&
            historyPositioned &&
            !historyAtBottom &&
            !highlightedMessageId ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
                <button
                  aria-label={
                    newMessageCount
                      ? `${newMessageCount} new ${newMessageCount === 1 ? "message" : "messages"}. Jump to latest messages`
                      : "Jump to latest messages"
                  }
                  className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full bg-[color:var(--px-navy)] px-4 text-sm font-black text-white shadow-[var(--px-shadow-strong)] transition hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] focus-visible:ring-offset-2 motion-reduce:transform-none"
                  onClick={jumpToLatest}
                  type="button"
                >
                  <ArrowDown aria-hidden size={17} />
                  {newMessageCount ? (
                    <span>
                      {newMessageCount} new{" "}
                      {newMessageCount === 1 ? "message" : "messages"}
                    </span>
                  ) : null}
                </button>
              </div>
            ) : null}
            <p aria-live="polite" className="sr-only">
              {newMessageCount
                ? `${newMessageCount} new ${newMessageCount === 1 ? "message" : "messages"}`
                : ""}
            </p>
          </div>

          <form
            aria-label="Message composer"
            className="message-composer min-w-0 max-w-full shrink-0 border-t border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-3 shadow-[0_-8px_28px_rgba(10,25,55,0.05)]"
            onFocusCapture={() =>
              setActivatedConversationId(activeConversation.id)
            }
            onSubmit={sendMessage}
          >
            <div className="mx-auto grid w-full min-w-0 max-w-3xl gap-2">
              {replyTarget ? (
                <div className="flex items-start justify-between gap-3 rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-primary-soft)] p-3">
                  <div className="min-w-0 border-l-4 border-[color:var(--px-primary)] pl-3">
                    <p className="text-xs font-black text-[color:var(--px-primary-ink)]">
                      Replying to {replyTarget.senderName}
                    </p>
                    <p className="mt-1 truncate text-sm text-[color:var(--px-text-muted)]">
                      {messageExcerpt(replyTarget)}
                    </p>
                  </div>
                  <button
                    aria-label="Cancel reply"
                    className="grid h-8 w-8 place-items-center rounded-full text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-surface)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                    onClick={() => setReplyTarget(null)}
                    type="button"
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : null}
              <div aria-label="Conversation shortcuts" className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                <button aria-label="Make a Deal" aria-expanded={dealRoomOpen} aria-haspopup="dialog"
                  className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-amber-300 bg-[#fff1c8] px-4 text-xs font-black text-[#6b4806] hover:bg-[#ffe3a3] dark:border-amber-500/50 dark:bg-[#4a3919] dark:text-amber-100"
                  onClick={() => setDealRoomOpen(true)} type="button">
                  <LockKeyhole aria-hidden size={16} /> {activeConversation.dealHref ? "Deal room" : "Make a Deal"}
                </button>
                {activeConversation.dealHref ? (
                  <Link className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface)] px-3 text-xs font-bold text-[color:var(--px-primary-ink)]" href={activeConversation.dealHref}>
                    <Handshake aria-hidden size={15} /> View agreement
                  </Link>
                ) : null}
                <Link className="inline-flex min-h-10 shrink-0 items-center rounded-full px-3 text-xs font-bold text-[color:var(--px-primary-ink)] hover:bg-[color:var(--px-muted)]" href={`/app/reports/new?targetType=CONVERSATION&targetId=${encodeURIComponent(activeConversation.id)}`}>
                  <Flag aria-hidden size={15} className="mr-1.5" /> Report
                </Link>
              </div>
              <div className="flex w-full min-w-0 max-w-full items-end gap-2 rounded-[26px] border-2 border-[color:var(--px-border-strong)] bg-[color:var(--px-surface-soft)] p-1.5 pl-2 focus-within:border-[color:var(--px-primary)]">
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button aria-label="Attachment options" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--px-primary-ink)] hover:bg-[color:var(--px-muted)] focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]" type="button"><Plus aria-hidden size={22} /></button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content align="start" side="top" sideOffset={8} className="z-[105] min-w-52 rounded-2xl border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface)] p-2 text-[color:var(--px-text)] shadow-2xl">
                      <DropdownMenu.Label className="px-3 py-2 text-xs font-black text-[color:var(--px-text-muted)]">Attachments</DropdownMenu.Label>
                      <DropdownMenu.Item
                        disabled={imageUploading || areImageUploadsPaused()}
                        onSelect={() => imageInputRef.current?.click()}
                        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-semibold text-[color:var(--px-text)] outline-none focus:bg-[color:var(--px-muted)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <ImageIcon aria-hidden size={18} /> {imageUploading ? "Sending photo…" : "Photo"}{areImageUploadsPaused() ? <span className="ml-auto text-[10px]">Paused</span> : null}
                      </DropdownMenu.Item>
                      <DropdownMenu.Item disabled className="flex min-h-11 cursor-not-allowed items-center gap-3 rounded-xl px-3 text-sm font-semibold text-[color:var(--px-text-muted)]">
                        <Mic aria-hidden size={18} /> Voice note <span className="ml-auto text-[10px]">Coming soon</span>
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
                <input
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Choose a photo to send"
                  className="sr-only"
                  disabled={imageUploading || areImageUploadsPaused()}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void uploadPhoto(file, activeConversation.id);
                  }}
                  ref={imageInputRef}
                  type="file"
                />
                <label className="sr-only" htmlFor="message-draft">
                  Message
                </label>
                <textarea
                  className="max-h-36 min-h-11 w-full min-w-0 flex-1 resize-none overflow-x-hidden overflow-y-hidden whitespace-pre-wrap bg-transparent px-2 py-2 text-sm text-[color:var(--px-text)] [overflow-wrap:anywhere] [word-break:break-word] outline-none placeholder:text-[color:var(--px-text-muted)]"
                  id="message-draft"
                  maxLength={2000}
                  onChange={(event) => {
                    const conversationId = activeConversation.id;
                    const nextDraft = event.target.value;
                    setDrafts((value) => ({
                      ...value,
                      [conversationId]: nextDraft,
                    }));
                    persistDraft(draftStorageKey, conversationId, nextDraft);
                    updateTyping(conversationId, nextDraft);
                    if (!isComposingRef.current && isDealComposerTrigger(nextDraft)) {
                      setDealRoomOpen(true);
                      setDrafts((current) => ({ ...current, [conversationId]: "" }));
                      persistDraft(draftStorageKey, conversationId, "");
                    }
                  }}
                  onCompositionEnd={() => {
                    isComposingRef.current = false;
                  }}
                  onCompositionStart={() => {
                    isComposingRef.current = true;
                  }}
                  onInput={(event) =>
                    resizeMessageComposer(event.currentTarget)
                  }
                  onKeyDown={(event) => {
                    if (
                      shouldSubmitMessage({
                        ctrlKey: event.ctrlKey,
                        isComposing:
                          isComposingRef.current ||
                          event.nativeEvent.isComposing,
                        key: event.key,
                        keyCode: event.keyCode,
                        metaKey: event.metaKey,
                        shiftKey: event.shiftKey,
                      })
                    ) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  placeholder="Type a message..."
                  ref={composerRef}
                  rows={1}
                  value={draft}
                  wrap="soft"
                />
                <button
                  aria-label="Send message"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#d4af37] text-[#141414] transition hover:bg-[#e8c75e] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                  disabled={!draft.trim()}
                  type="submit"
                >
                  <Send size={18} />
                </button>
              </div>
              <p className="hidden px-1 text-[10px] font-semibold text-[color:var(--px-text-muted)] sm:block">
                Enter adds a new line. Ctrl+Enter or Command+Enter sends.
                {" Use Make a Deal to open the Deal room."}
              </p>
            </div>
            {sendError ? (
              <p
                className="mx-auto mt-2 max-w-3xl text-sm font-semibold text-[color:var(--px-error)]"
                role="alert"
              >
                {sendError}
              </p>
            ) : null}
          </form>
        </section>
      ) : null}

      <ConversationDetails
        conversation={activeConversation}
        onClose={() => setDetailsOpen(false)}
        onRemove={() => void removeConversation()}
        open={detailsOpen}
      />
      {activeConversation ? (
        <ChatDealRoom
          conversation={activeConversation}
          onCreateTerms={() => {
            setDealRoomOpen(false);
            if (activeConversation.dealOffer) setDealOfferOpen(true);
          }}
          onLinkedListing={(listing) => {
            const conversationId = activeConversation.id;
            setSyncedConversations((current) => current.map((conversation) =>
              conversation.id === conversationId
                ? {
                    ...conversation,
                    context: listing.title,
                    opportunityTitle: listing.title,
                    dealOffer: { currency: listing.currency, opportunityTitle: listing.title },
                  }
                : conversation,
            ));
            setDealRoomOpen(false);
            setDealOfferOpen(true);
          }}
          onRequestListing={() => {
            const conversationId = activeConversation.id;
            const requestText = "I'd like to make a Deal with you on PtahX. Please share your approved listing so we can submit and lock the terms securely.";
            setDrafts((current) => ({ ...current, [conversationId]: requestText }));
            persistDraft(draftStorageKey, conversationId, requestText);
            setDealRoomOpen(false);
            window.setTimeout(() => composerRef.current?.focus(), 0);
          }}
          onOpenChange={setDealRoomOpen}
          open={dealRoomOpen}
        />
      ) : null}
      {activeConversation?.dealOffer && dealOfferOpen ? (
        <ConversationDealOfferDialog
          conversationId={activeConversation.id}
          currentUserId={currentUserId}
          currency={activeConversation.dealOffer.currency}
          onOpenChange={setDealOfferOpen}
          onSubmitted={addSubmittedProposalEvent}
          open={dealOfferOpen}
          opportunityTitle={activeConversation.dealOffer.opportunityTitle}
          participantName={activeConversation.participantName}
        />
      ) : null}
    </section>
  );
}

function MessageBubble({
  conversationId,
  currentUserId,
  editingMessageId,
  editDraft,
  editError,
  highlighted,
  isEditPending,
  jumpToMessage,
  message,
  onCancelEdit,
  onChangeEdit,
  onCloseActionMenu,
  onDelete,
  onDiscardFailed,
  onReply,
  onRetry,
  onSaveEdit,
  onStartEdit,
  onToggleActionMenu,
  openActionMenu,
  refCallback,
  useBrowserFormatting,
}: {
  conversationId: string;
  currentUserId: string;
  editingMessageId: string;
  editDraft: string;
  editError: string;
  highlighted: boolean;
  isEditPending: boolean;
  jumpToMessage: (messageId: string) => void;
  message: WorkspaceMessage;
  onCancelEdit: () => void;
  onChangeEdit: (value: string) => void;
  onCloseActionMenu: () => void;
  onDelete: () => void;
  onDiscardFailed: (message: WorkspaceMessage) => void;
  onReply: () => void;
  onRetry: (message: WorkspaceMessage) => void;
  onSaveEdit: (message: WorkspaceMessage) => void;
  onStartEdit: (message: WorkspaceMessage) => void;
  onToggleActionMenu: (messageId: string) => void;
  openActionMenu: boolean;
  refCallback: (node: HTMLDivElement | null) => void;
  useBrowserFormatting: boolean;
}) {
  const mine = message.senderId === currentUserId;
  const editing = editingMessageId === message.id;
  const isLocal = message.id.startsWith("local-");
  const canEdit =
    mine && !isLocal && !message.deletedAt && message.canMutate !== false;
  const canUseActions = !isLocal && !message.deletedAt;
  const editIsComposingRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressConsumedRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const toast = useToast();

  const copyMessage = useCallback(async () => {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(message.body);
      toast({ title: "Message copied", tone: "success" });
    } catch {
      toast({
        description: "Select the message text and copy it manually.",
        title: "Could not copy message",
        tone: "error",
      });
    }
  }, [message.body, toast]);

  const handleTouchStart = useCallback(
    (event: React.TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || !canUseActions) return;
      if (
        (event.target as HTMLElement).closest(
          "a, button, [role=button], input, textarea, select, summary",
        )
      )
        return;
      longPressConsumedRef.current = false;
      setSwipeOffset(0);
      longPressStartRef.current = { x: touch.clientX, y: touch.clientY };
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        longPressConsumedRef.current = true;
        swipeStartRef.current = null;
        setSwipeOffset(0);
        if (!openActionMenu) onToggleActionMenu(message.id);
      }, 500);
      swipeStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
      };
    },
    [canUseActions, message.id, onToggleActionMenu, openActionMenu],
  );

  const handleTouchMove = useCallback(
    (event: React.TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      if (longPressTimerRef.current && longPressStartRef.current) {
        const dx = Math.abs(touch.clientX - longPressStartRef.current.x);
        const dy = Math.abs(touch.clientY - longPressStartRef.current.y);
        if (dx > 10 || dy > 10) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
      }
      if (swipeStartRef.current && !longPressConsumedRef.current && !mine) {
        const dx = touch.clientX - swipeStartRef.current.x;
        const dy = Math.abs(touch.clientY - swipeStartRef.current.y);
        if (dx > 10 && dx > dy * 1.5) {
          event.preventDefault();
          setSwipeOffset(Math.min(dx, 100));
        }
      }
    },
    [mine],
  );

  const handleTouchEnd = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
    if (!longPressConsumedRef.current && swipeOffset >= 70 && !mine) {
      onReply();
    }
    longPressConsumedRef.current = false;
    setSwipeOffset(0);
    swipeStartRef.current = null;
  }, [swipeOffset, mine, onReply]);

  const handleTouchCancel = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
    longPressConsumedRef.current = false;
    swipeStartRef.current = null;
    setSwipeOffset(0);
  }, []);

  useEffect(
    () => () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
      }
    },
    [],
  );

  const handleContextMenu = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      longPressStartRef.current = null;
      longPressConsumedRef.current = true;
      swipeStartRef.current = null;
      setSwipeOffset(0);
      if (!openActionMenu) onToggleActionMenu(message.id);
    },
    [message.id, onToggleActionMenu, openActionMenu],
  );

  return (
    <div
      aria-current={highlighted ? "true" : undefined}
      className={`flex scroll-mt-24 ${mine ? "justify-end" : "justify-start"}`}
      data-message-id={message.id}
      onContextMenu={handleContextMenu}
      onTouchCancel={handleTouchCancel}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      onTouchStart={handleTouchStart}
      ref={refCallback}
    >
      <div
        className={`group min-w-0 max-w-[min(88%,40rem)] touch-pan-y overflow-visible rounded-[20px] px-3.5 py-2.5 shadow-sm transition motion-reduce:transform-none ${
          swipeOffset > 0 ? "relative" : ""
        } ${
          mine
            ? "rounded-br-md bg-[#f9f0d2] text-[#30240b] ring-1 ring-[#e2ce91] dark:bg-[#40351b] dark:text-amber-50 dark:ring-[#8f7433]"
            : "rounded-bl-md bg-[color:var(--px-surface)] text-[color:var(--px-text)] ring-1 ring-[color:var(--px-border)]"
        } ${highlighted ? "ring-4 ring-[color:var(--px-warning)]" : ""}`}
        style={
          swipeOffset > 0
            ? { transform: `translateX(${Math.round(swipeOffset * 0.35)}px)` }
            : undefined
        }
      >
        <div className="mb-1 flex items-center justify-between gap-3">
          <p
            className={`truncate text-[10px] font-black uppercase tracking-wide ${mine ? "text-[#765300] dark:text-amber-200" : "text-[color:var(--px-primary-ink)]"}`}
          >
            {message.senderName}
          </p>
          {canUseActions ? (
            <div className="relative flex items-center gap-1">
              <div
                className={`hidden items-center gap-0.5 rounded-xl bg-[color:var(--px-surface-soft)] p-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100 sm:flex ${
                  mine ? "order-first" : "order-last"
                }`}
              >
                <button
                  aria-label="Reply"
                  className="grid h-8 w-8 place-items-center rounded-lg text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-hover)] hover:text-[color:var(--px-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                  type="button"
                  onClick={onReply}
                >
                  <Reply aria-hidden size={14} />
                </button>
                <button
                  aria-label="Copy"
                  className="grid h-8 w-8 place-items-center rounded-lg text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-hover)] hover:text-[color:var(--px-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                  type="button"
                  onClick={() => void copyMessage()}
                >
                  <Copy aria-hidden size={14} />
                </button>
                {canEdit ? (
                  <button
                    aria-label="Edit"
                    className="grid h-8 w-8 place-items-center rounded-lg text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-hover)] hover:text-[color:var(--px-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                    type="button"
                    onClick={() => onStartEdit(message)}
                  >
                    <Pencil aria-hidden size={14} />
                  </button>
                ) : null}
                {canEdit ? (
                  <button
                    aria-label="Remove message"
                    className="grid h-8 w-8 place-items-center rounded-lg text-[color:var(--px-error)] hover:bg-red-50 dark:hover:bg-red-950/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                    type="button"
                    onClick={onDelete}
                  >
                    <Trash2 aria-hidden size={14} />
                  </button>
                ) : null}
              </div>
              <MessageActionMenu
                canEdit={canEdit}
                conversationId={conversationId}
                isOpen={openActionMenu}
                message={message}
                mine={mine}
                onCopy={copyMessage}
                onClose={onCloseActionMenu}
                onDelete={onDelete}
                onReply={onReply}
                onStartEdit={() => onStartEdit(message)}
                onToggle={() => onToggleActionMenu(message.id)}
              />
            </div>
          ) : null}
        </div>

        {message.replyTo ? (
          <button
            className={`mb-2 block w-full rounded-2xl border-l-4 p-3 text-left focus:outline-none focus-visible:ring-2 ${
              mine
                ? "border-[#967526] bg-white/55 focus-visible:ring-[#967526] dark:bg-black/15"
                : "border-[color:var(--px-primary)] bg-[color:var(--px-muted)] focus-visible:ring-[color:var(--px-focus)]"
            }`}
            onClick={() => jumpToMessage(message.replyTo?.id ?? "")}
            type="button"
          >
            <p
              className={`text-xs font-black ${mine ? "text-[#654700] dark:text-amber-100" : "text-[color:var(--px-primary-ink)]"}`}
            >
              {message.replyTo.senderName}
            </p>
            <p
              className={`mt-1 line-clamp-2 text-xs leading-5 ${mine ? "text-[#654700] dark:text-amber-100" : "text-[color:var(--px-text-muted)]"}`}
            >
              {messageExcerpt(message.replyTo)}
            </p>
          </button>
        ) : null}

        {message.deletedAt ? (
          <p className="text-sm italic leading-6 opacity-80">
            This message was removed from the chat view.
          </p>
        ) : editing ? (
          <div className="grid gap-2">
            <label className="sr-only" htmlFor={`edit-${message.id}`}>
              Edit message
            </label>
            <textarea
              className="min-h-20 resize-none rounded-xl border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface)] px-3 py-2 text-sm leading-6 text-[color:var(--px-text)] caret-[color:var(--px-primary)] outline-none placeholder:text-[color:var(--px-text-muted)] focus:ring-2 focus:ring-[color:var(--px-focus)]"
              id={`edit-${message.id}`}
              maxLength={2000}
              onChange={(event) => onChangeEdit(event.target.value)}
              onCompositionEnd={() => {
                editIsComposingRef.current = false;
              }}
              onCompositionStart={() => {
                editIsComposingRef.current = true;
              }}
              onInput={autoResize}
              onKeyDown={(event) => {
                const composing =
                  editIsComposingRef.current ||
                  event.nativeEvent.isComposing ||
                  event.keyCode === 229;
                if (event.key === "Escape" && !composing) {
                  event.preventDefault();
                  onCancelEdit();
                }
                if (
                  shouldSubmitMessage({
                    ctrlKey: event.ctrlKey,
                    isComposing:
                      editIsComposingRef.current ||
                      event.nativeEvent.isComposing,
                    key: event.key,
                    keyCode: event.keyCode,
                    metaKey: event.metaKey,
                    shiftKey: event.shiftKey,
                  })
                ) {
                  event.preventDefault();
                  onSaveEdit(message);
                }
              }}
              rows={2}
              value={editDraft}
            />
            {editError ? (
              <p className="text-xs font-semibold text-[color:var(--px-error)]">
                {editError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                className="rounded-lg border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-3 py-1.5 text-xs font-bold text-[color:var(--px-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                onClick={onCancelEdit}
                type="button"
              >
                Cancel
              </button>
              <button
                className="rounded-lg bg-[color:var(--px-primary)] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                disabled={!editDraft.trim() || isEditPending}
                onClick={() => onSaveEdit(message)}
                type="button"
              >
                {isEditPending ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <p className="min-w-0 whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere] [word-break:break-word]">
            {message.body}
          </p>
        )}
        {!message.deletedAt && !editing && message.attachments?.length ? (
          <div className="mt-2 grid gap-2">
            {message.attachments.map((image) => (
              <a
                className="block overflow-hidden rounded-xl border border-current/15 focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                href={image.url}
                key={image.id}
                rel="noopener noreferrer"
                target="_blank"
                title="Open private photo"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- authenticated images must keep the viewer's cookie (Next Image optimizer cannot). */}
                <img
                  alt={image.filename || "Photo attachment"}
                  className="max-h-80 w-auto max-w-full object-contain"
                  loading="lazy"
                  src={image.url}
                />
              </a>
            ))}
          </div>
        ) : null}
        <div
          className={`mt-2 flex items-center justify-end gap-1 text-[10px] ${mine ? "text-[#765300] dark:text-amber-200" : "text-[color:var(--px-text-muted)]"}`}
        >
          {message.editedAt ? <span>Edited</span> : null}
          <span>
            {formatMessageTime(message.createdAt, useBrowserFormatting)}
          </span>
          {mine ? <MessageStateIcon message={message} /> : null}
        </div>
        {mine && message.status === "failed" ? (
          <div className="mt-1 flex items-center justify-end gap-2">
            <button
              className="min-h-9 rounded-lg bg-emerald-700 px-2.5 text-[11px] font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
              onClick={() => onRetry(message)}
              type="button"
            >
              Retry
            </button>
            <button
              className="min-h-9 rounded-lg px-2.5 text-[11px] font-semibold text-[#654700] underline dark:text-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
              onClick={() => onDiscardFailed(message)}
              type="button"
            >
              Discard
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ConversationEventCard({
  event,
  canRespond,
  highlighted,
  refCallback,
  useBrowserFormatting,
}: {
  event: WorkspaceConversationEvent;
  canRespond: boolean;
  highlighted: boolean;
  refCallback: (node: HTMLDivElement | null) => void;
  useBrowserFormatting: boolean;
}) {
  const versionNumber = getSnapshotNumber(event.snapshot, "versionNumber");
  const amountMinor = getSnapshotString(event.snapshot, "amountMinor");
  const currency = getSnapshotString(event.snapshot, "currency");
  const reason = getSnapshotString(event.snapshot, "reason");
  const description = getSnapshotString(event.snapshot, "description");
  const deliverySubmitted = event.type === "MILESTONE_SUBMITTED";
  const deliveryApproved = event.type === "MILESTONE_APPROVED";
  const simulatedRelease = event.type === "SIMULATED_RELEASE_RECORDED";
  const statusChanged = event.type === "DEAL_STATUS_CHANGED";
  const deliveryTitle = getSnapshotString(event.snapshot, "title");
  const recordedStatus = getSnapshotString(event.snapshot, "dealStatus") ?? getSnapshotString(event.snapshot, "toStatus") ?? getSnapshotString(event.snapshot, "status");
  const dealEvent = event.type === "DEAL_CREATED" || statusChanged || deliverySubmitted || deliveryApproved || simulatedRelease;
  const objection = event.type === "PROPOSAL_OBJECTION_RAISED";
  const accepted = event.type === "PROPOSAL_ACCEPTED";
  const rejected = event.type === "PROPOSAL_REJECTED";
  const termsEvent = [
    "PROPOSAL_SUBMITTED",
    "PROPOSAL_REVISION_SUBMITTED",
  ].includes(event.type);
  const deliveryDays = getSnapshotNumber(event.snapshot, "deliveryDays");
  const revisions = getSnapshotNumber(event.snapshot, "includedRevisions");
  const mayDecide = canRespond && termsEvent && event.proposalHref === "/app/proposals/received" && Boolean(event.proposalVersionId);
  const title = event.type === "DEAL_CREATED"
    ? "Deal record created"
    : statusChanged ? "Deal status updated"
    : deliverySubmitted ? "Delivery submitted"
    : deliveryApproved ? "Delivery approved"
    : simulatedRelease ? "Simulated release recorded"
    : objection
      ? `Objection to proposal version ${versionNumber ?? ""}`.trim()
      : accepted
        ? `Proposal version ${versionNumber ?? ""} accepted`.trim()
        : rejected
          ? `Proposal version ${versionNumber ?? ""} rejected`.trim()
          : event.type === "PROPOSAL_REVISION_SUBMITTED"
            ? `Proposal revision ${versionNumber ?? ""} submitted`.trim()
            : event.type === "PROPOSAL_SUBMITTED"
              ? `Proposal version ${versionNumber ?? ""} submitted`.trim()
              : formatEventType(event.type);

  return (
    <div
      aria-current={highlighted ? "true" : undefined}
      className="flex scroll-mt-24 justify-center"
      data-event-id={event.id}
      ref={refCallback}
    >
      <article
        className={`w-full max-w-xl overflow-hidden rounded-3xl border bg-[color:var(--px-surface)] shadow-sm transition ${
          highlighted
            ? "border-[color:var(--px-warning)] ring-4 ring-[color:var(--px-warning)]/30"
            : "border-[color:var(--px-border)]"
        }`}
      >
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 ${
            objection
              ? "bg-amber-500/10 text-amber-800 dark:text-amber-200"
              : rejected
                ? "bg-red-500/10 text-red-700 dark:text-red-200"
                : accepted || deliveryApproved || event.type === "DEAL_CREATED"
                  ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                  : "bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-current/10">
              {dealEvent ? (
                <Handshake aria-hidden size={17} />
              ) : (
                <ShieldCheck aria-hidden size={17} />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.14em] opacity-65">
                PtahX system record
              </p>
              <h3 className="truncate text-sm font-black">{title}</h3>
            </div>
          </div>
          <span className="shrink-0 text-[10px] font-bold opacity-70">
            {formatMessageTime(event.createdAt, useBrowserFormatting)}
          </span>
        </div>
        <div className="p-4">
          {amountMinor && currency ? (
            <p className="text-xl font-black text-[color:var(--px-text)]">
              {formatMinorMoney(amountMinor, currency, useBrowserFormatting)}
            </p>
          ) : null}
          {deliveryTitle && deliverySubmitted ? <p className="text-sm font-bold text-[color:var(--px-text)] break-words">{deliveryTitle}</p> : null}
          {recordedStatus && (statusChanged || deliveryApproved) ? <p className="mt-2 text-xs font-semibold text-[color:var(--px-text-muted)]">Deal status: {recordedStatus.replaceAll("_", " ").toLowerCase()}</p> : null}
          {description && (termsEvent || accepted) ? (
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[color:var(--px-text-muted)]">
              {description}
            </p>
          ) : null}
          {(termsEvent || accepted) && deliveryDays !== null ? <p className="mt-2 text-xs font-semibold text-[color:var(--px-text-muted)]">{deliveryDays} days{revisions !== null ? ` · ${revisions} included revisions` : ""}</p> : null}
          {reason ? (
            <blockquote className="mt-2 border-l-4 border-amber-400 pl-3 text-sm leading-6 text-[color:var(--px-text)]">
              {reason}
            </blockquote>
          ) : null}
          <p className="mt-3 text-xs leading-5 text-[color:var(--px-text-muted)]">
            {termsEvent
              ? "This submitted version is locked. Any term change requires a new numbered revision."
              : accepted
                ? "Acceptance applies only to this exact locked version and is retained in the Deal history."
                : deliverySubmitted
                  ? "Work was submitted for review. Open the Deal to view the recorded delivery details."
                  : deliveryApproved
                    ? "Delivery approval is recorded. Online payment is not active; no real funds were released."
                    : simulatedRelease
                      ? "Simulation record only. No real funds were collected, held, transferred or released."
                      : dealEvent
                        ? "This is an agreement record. Online payment is not active, and PtahX has not collected or held funds."
                  : objection
                    ? "The submitted terms remain unchanged. The proposal creator can prepare a separate revision."
                    : rejected
                      ? "This decision is retained in the proposal history."
                      : "This system event is retained as part of the conversation history."}
          </p>
          {mayDecide ? (
            <div className="mt-3 grid gap-2 border-t border-[color:var(--px-border)] pt-3">
              <p className="text-xs text-[color:var(--px-text-muted)]">Review these exact terms. Discuss questions in this chat or request a new version. Acceptance creates an agreement record only; no payment is collected.</p>
              <div className="flex flex-wrap gap-2">
                <form action={acceptProposalAction}>
                  <input type="hidden" name="versionId" value={event.proposalVersionId!} />
                  <input type="hidden" name="returnToChat" value="true" />
                  <PendingSubmitButton pendingLabel="Accepting…" type="submit">Accept proposal</PendingSubmitButton>
                </form>
                <form action={rejectProposalAction}>
                  <input type="hidden" name="versionId" value={event.proposalVersionId!} />
                  <PendingSubmitButton pendingLabel="Rejecting…" type="submit" variant="outline">Reject</PendingSubmitButton>
                </form>
              </div>
              <details className="rounded-lg border border-[color:var(--px-border)] p-2">
                <summary className="cursor-pointer py-2 text-xs font-bold">Request changes</summary>
                <form action={raiseProposalObjectionAction} className="mt-2 grid gap-2">
                  <input type="hidden" name="versionId" value={event.proposalVersionId!} />
                  <label className="grid gap-1 text-xs">What should change?<textarea name="reason" minLength={10} maxLength={1200} required rows={3} className="w-full rounded-lg border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-2 text-base text-[color:var(--px-text)]" /></label>
                  <PendingSubmitButton pendingLabel="Sending…" type="submit" variant="secondary">Send requested changes</PendingSubmitButton>
                </form>
              </details>
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--px-border)] pt-3">
            <p className="text-[10px] font-bold text-[color:var(--px-text-muted)]">
              {event.actorName
                ? `Recorded by ${event.actorName}`
                : "Recorded by PtahX"}
            </p>
            {event.dealHref ? (
              <Link
                className="text-xs font-black text-[color:var(--px-primary-ink)] hover:underline"
                href={event.dealHref}
              >
                Open Deal
              </Link>
            ) : event.proposalHref ? (
              <Link
                className="text-xs font-black text-[color:var(--px-primary-ink)] hover:underline"
                href={event.proposalHref}
              >
                Review proposal
              </Link>
            ) : null}
          </div>
        </div>
      </article>
    </div>
  );
}

function DealSummaryCard({
  deal,
  href,
  useBrowserFormatting,
}: {
  deal: NonNullable<WorkspaceConversation["deal"]>;
  href?: string;
  useBrowserFormatting: boolean;
}) {
  const simulated = deal.settlementMode !== "PROVIDER_DISABLED";

  return (
    <article className="overflow-hidden rounded-3xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 bg-[linear-gradient(135deg,var(--px-navy),var(--px-navy-3))] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15">
            <Handshake aria-hidden size={19} />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/60">
              Linked Deal {deal.versionLabel ? `· ${deal.versionLabel}` : ""}
            </p>
            <h3 className="truncate text-sm font-black">{deal.title}</h3>
          </div>
        </div>
        <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ring-1 ring-white/15">
          {deal.status.replaceAll("_", " ")}
        </span>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <p className="text-lg font-black text-[color:var(--px-text)]">
            {formatMinorMoney(
              deal.amountMinor,
              deal.currency,
              useBrowserFormatting,
            )}
          </p>
          <p className="mt-1 max-w-xl text-xs leading-5 text-[color:var(--px-text-muted)]">
            {simulated
              ? "Simulated agreement-state tracking only. PtahX has not collected, held, transferred, or released funds."
              : "Online payment is not active. This card records agreed terms only; no funds have been collected or held."}
          </p>
        </div>
        {href ? (
          <Link
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[color:var(--px-primary)] px-4 text-sm font-black text-white transition hover:bg-[color:var(--px-primary-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
            href={href}
          >
            View Deal
          </Link>
        ) : null}
      </div>
    </article>
  );
}

function DateSeparator({
  useBrowserFormatting,
  value,
}: {
  useBrowserFormatting: boolean;
  value: string;
}) {
  return (
    <div className="flex items-center gap-3 py-1" role="separator">
      <span className="h-px flex-1 bg-[color:var(--px-border)]" />
      <span className="rounded-full bg-[color:var(--px-surface)] px-3 py-1 text-[10px] font-black uppercase tracking-wide text-[color:var(--px-text-muted)] shadow-sm ring-1 ring-[color:var(--px-border)]">
        {formatMessageDay(value, useBrowserFormatting)}
      </span>
      <span className="h-px flex-1 bg-[color:var(--px-border)]" />
    </div>
  );
}

function MessageActionMenu({
  canEdit,
  conversationId,
  isOpen,
  message,
  mine,
  onCopy,
  onClose,
  onDelete,
  onReply,
  onStartEdit,
  onToggle,
}: {
  canEdit: boolean;
  conversationId: string;
  isOpen: boolean;
  message: WorkspaceMessage;
  mine: boolean;
  onCopy: () => Promise<void>;
  onClose: () => void;
  onDelete: () => void;
  onReply: () => void;
  onStartEdit: () => void;
  onToggle: () => void;
}) {
  const reportHref = `/app/reports/new?targetType=MESSAGE&targetId=${encodeURIComponent(message.id)}&conversationId=${encodeURIComponent(conversationId)}&messageId=${encodeURIComponent(message.id)}`;

  return (
    <DropdownMenu.Root
      onOpenChange={(open) => {
        if (open && !isOpen) onToggle();
        if (!open && isOpen) onClose();
      }}
      open={isOpen}
    >
      <DropdownMenu.Trigger asChild>
        <button
          aria-label="Message actions"
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full focus:outline-none focus-visible:ring-2 ${
            mine
              ? "text-[#654700] hover:bg-[#efdfa9] focus-visible:ring-[#967526] dark:text-amber-100 dark:hover:bg-white/10 dark:focus-visible:ring-amber-200"
              : "text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus-visible:ring-[color:var(--px-focus)]"
          }`}
          type="button"
        >
          <MoreVertical aria-hidden size={15} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          className="z-[95] grid min-w-40 gap-1 rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-1 text-[color:var(--px-text)] shadow-lg"
          sideOffset={4}
        >
          <DropdownMenu.Item asChild>
            <button
              className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold outline-none hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]"
              onClick={onReply}
              type="button"
            >
              <Reply aria-hidden size={14} />
              Reply
            </button>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild>
            <button
              className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold outline-none hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]"
              onClick={() => void onCopy()}
              type="button"
            >
              <Copy aria-hidden size={14} />
              Copy
            </button>
          </DropdownMenu.Item>
          {canEdit ? (
            <DropdownMenu.Item asChild>
              <button
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold outline-none hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]"
                onClick={onStartEdit}
                type="button"
              >
                <Pencil aria-hidden size={14} />
                Edit
              </button>
            </DropdownMenu.Item>
          ) : null}
          {canEdit ? (
            <DropdownMenu.Item asChild>
              <button
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold text-[color:var(--px-error)] outline-none hover:bg-red-50 focus:bg-red-50 dark:hover:bg-red-950/30 dark:focus:bg-red-950/30"
                onClick={onDelete}
                type="button"
              >
                <Trash2 aria-hidden size={14} />
                Remove message
              </button>
            </DropdownMenu.Item>
          ) : null}
          {!mine && !message.id.startsWith("local-") ? (
            <DropdownMenu.Item asChild>
              <Link
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-bold outline-none hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]"
                href={reportHref}
              >
                <Flag aria-hidden size={14} />
                Report
              </Link>
            </DropdownMenu.Item>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function ConversationDetails({
  conversation,
  onClose,
  onRemove,
  open,
}: {
  conversation?: WorkspaceConversation;
  onClose: () => void;
  onRemove: () => void;
  open: boolean;
}) {
  if (!conversation) return null;

  return (
    <>
      <aside className="hidden min-h-0 border-l border-[color:var(--px-border)] 2xl:flex">
        <ConversationDetailsContent
          conversation={conversation}
          modal={false}
          onRemove={onRemove}
        />
      </aside>
      <Dialog.Root
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
        open={open}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80] bg-[color:var(--px-overlay)] backdrop-blur-[2px]" />
          <Dialog.Content className="fixed inset-0 z-[81] flex h-dvh min-h-0 w-full flex-col bg-[color:var(--px-surface)] shadow-[var(--px-shadow-strong)] focus:outline-none sm:left-auto sm:right-0 sm:w-[min(28rem,100vw)]">
            <Dialog.Description className="sr-only">
              Profile and conversation actions for{" "}
              {conversation.participantName}.
            </Dialog.Description>
            <ConversationDetailsContent
              conversation={conversation}
              key={conversation.id}
              modal
              onRemove={onRemove}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function ConversationDetailsContent({
  conversation,
  modal,
  onRemove,
}: {
  conversation: WorkspaceConversation;
  modal: boolean;
  onRemove: () => void;
}) {
  const profileHref = conversation.participantUsername
    ? `/u/${encodeURIComponent(conversation.participantUsername)}`
    : null;

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-[color:var(--px-surface)]">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color:var(--px-border)] px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        {modal ? (
          <Dialog.Title className="font-black text-[color:var(--px-text)]">
            Profile preview
          </Dialog.Title>
        ) : (
          <h3 className="font-black text-[color:var(--px-text)]">
            Profile preview
          </h3>
        )}
        <div className="flex items-center gap-1">
          {profileHref ? (
            <Link
              className="inline-flex min-h-10 items-center rounded-lg px-3 text-xs font-black text-[color:var(--px-primary-ink)] transition hover:bg-[color:var(--px-primary-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
              href={profileHref}
            >
              Full profile
            </Link>
          ) : null}
          {modal ? (
            <Dialog.Close asChild>
              <button
                aria-label="Close profile preview"
                className="grid h-11 w-11 place-items-center rounded-full text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                type="button"
              >
                <X aria-hidden size={18} />
              </button>
            </Dialog.Close>
          ) : null}
        </div>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4"
        data-profile-preview-scroll="true"
      >
        <div className="grid gap-4">
          <div className="rounded-3xl bg-[color:var(--px-surface-soft)] p-5 text-center ring-1 ring-[color:var(--px-border)]">
            {profileHref ? (
              <Link
                aria-label={`View ${conversation.participantName} profile`}
                className="mx-auto block w-fit rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                href={profileHref}
              >
                <Avatar
                  imageUrl={conversation.participantImageUrl}
                  name={conversation.participantName}
                  presence={conversation.participantPresence}
                  size="lg"
                />
              </Link>
            ) : (
              <Avatar
                imageUrl={conversation.participantImageUrl}
                name={conversation.participantName}
                presence={conversation.participantPresence}
                size="lg"
              />
            )}
            <h3 className="mt-3 break-words font-black text-[color:var(--px-text)]">
              {conversation.participantName}
            </h3>
            <p className="break-all text-xs text-[color:var(--px-text-muted)]">
              @{conversation.participantUsername ?? "ptahx-member"}
            </p>
            <p className="mt-2 text-sm leading-6 text-[color:var(--px-text-muted)]">
              {presenceLabel(conversation.participantPresence) ??
                conversation.participantRole ??
                "PtahX member"}
            </p>
            {profileHref ? (
              <Link
                className="mt-4 inline-flex min-h-11 items-center rounded-[var(--px-radius-sm)] bg-[color:var(--px-primary)] px-4 text-sm font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                href={profileHref}
              >
                Open complete profile
              </Link>
            ) : null}
            {conversation.participantProfile ? (
              <div className="mt-4 border-t border-[color:var(--px-border)] pt-4 text-left">
                <p className="text-sm font-black text-[color:var(--px-text)]">
                  {conversation.participantProfile.headline}
                </p>
                {conversation.participantProfile.location ? (
                  <p className="mt-1 text-xs font-semibold text-[color:var(--px-text-muted)]">
                    {conversation.participantProfile.location}
                  </p>
                ) : null}
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[color:var(--px-text-muted)]">
                  {conversation.participantProfile.biography}
                </p>
                {conversation.participantProfile.skills.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {conversation.participantProfile.skills.map((skill) => (
                      <span
                        className="rounded-full bg-[color:var(--px-surface)] px-2.5 py-1 text-xs font-bold text-[color:var(--px-text-muted)]"
                        key={skill}
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            {conversation.participantId ? (
              <div className="mt-3 flex flex-col gap-2">
                <Link
                  className="inline-flex min-h-11 items-center justify-center rounded-[var(--px-radius-sm)] border border-[color:var(--px-border-strong)] px-4 text-sm font-bold text-[color:var(--px-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                  href={`/app/reports/new?targetType=USER&targetId=${encodeURIComponent(
                    conversation.participantId,
                  )}`}
                >
                  Report profile
                </Link>
                <form
                  action={blockUserAction.bind(
                    null,
                    conversation.participantId,
                  )}
                >
                  <PendingSubmitButton
                    className="w-full border border-red-300 bg-red-50 font-bold text-red-900 hover:bg-red-100 dark:border-red-500/60 dark:bg-[#4a1d20] dark:text-red-100 dark:hover:bg-[#65272a]"
                    pendingLabel="Blocking..."
                    type="submit"
                    variant="outline"
                  >
                    Block member
                  </PendingSubmitButton>
                </form>
                <Link href="/app/settings/blocked" className="inline-flex min-h-11 items-center justify-center rounded-xl text-sm font-bold text-[color:var(--px-primary-ink)] underline underline-offset-4">
                  Manage blocked people · Unblock
                </Link>
              </div>
            ) : null}
          </div>

          <div className="rounded-3xl bg-[color:var(--px-surface-soft)] p-4 ring-1 ring-[color:var(--px-border)]">
            <h3 className="font-bold text-[color:var(--px-text)]">
              Conversation context
            </h3>
            <p className="mt-2 text-sm leading-6 text-[color:var(--px-text-muted)]">
              {conversation.opportunityTitle ??
                conversation.context ??
                "Professional conversation"}
            </p>
            {conversation.dealHref ? (
              <Link
                className="mt-3 inline-flex min-h-11 items-center rounded-[var(--px-radius-sm)] bg-[color:var(--px-primary)] px-4 text-sm font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                href={conversation.dealHref}
              >
                Open linked deal
              </Link>
            ) : (
              <p className="mt-3 rounded-[var(--px-radius-sm)] bg-[color:var(--px-surface)] p-3 text-sm font-semibold text-[color:var(--px-text-muted)]">
                No deal is linked to this conversation.
              </p>
            )}
          </div>

          <div
            className="rounded-3xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-4"
            data-profile-preview-end="true"
          >
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[color:var(--px-muted)] text-[color:var(--px-text-muted)]">
                <UserRoundX aria-hidden size={18} />
              </span>
              <div>
                <h3 className="text-sm font-black text-[color:var(--px-text)]">
                  Your chat list
                </h3>
                <p className="mt-1 text-xs leading-5 text-[color:var(--px-text-muted)]">
                  Removing this chat only hides it for you. Messages, deal
                  records, reports, and the other participant&apos;s copy
                  remain.
                </p>
              </div>
            </div>
            <button
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[color:var(--px-border-strong)] px-4 text-sm font-bold text-[color:var(--px-text)] transition hover:bg-[color:var(--px-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
              onClick={onRemove}
              type="button"
            >
              Remove chat for me
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const Avatar = memo(function Avatar({
  imageUrl,
  name,
  presence = "hidden",
  size = "md",
}: {
  imageUrl?: string | null;
  name: string;
  presence?: "hidden" | "online" | "recent" | "offline";
  size?: "md" | "lg";
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const dimensions =
    size === "lg" ? "mx-auto h-20 w-20 text-xl" : "h-11 w-11 text-sm";
  const avatarColors = ["bg-[#171717]", "bg-[#765300]", "bg-[#404040]", "bg-[#8a6100]", "bg-[#555555]", "bg-[#674a15]"] as const;
  const colorIndex = Array.from(name).reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % avatarColors.length;

  return (
    <div className="relative shrink-0">
      <div
        className={`${dimensions} grid overflow-hidden place-items-center rounded-full ${avatarColors[colorIndex]} font-black text-white ring-2 ring-[color:var(--px-surface)]`}
      >
        {imageUrl && !imageFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            alt={`${name} avatar`}
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
            src={imageUrl}
          />
        ) : (
          initials
        )}
      </div>
      {presence === "online" ? (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full bg-green-500 ring-2 ring-[color:var(--px-surface)]"
          title="Online"
        />
      ) : presence === "recent" ? (
        <span
          aria-label="Recently active"
          className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full bg-amber-400 ring-2 ring-[color:var(--px-surface)]"
          title="Recently active"
        />
      ) : null}
    </div>
  );
});

const MESSAGE_COMPOSER_MIN_HEIGHT = 44;
const MESSAGE_COMPOSER_MAX_HEIGHT = 144;

function resizeMessageComposer(target: HTMLTextAreaElement | null) {
  if (!target) return;
  target.style.height = "auto";
  const contentHeight = target.value
    ? target.scrollHeight
    : MESSAGE_COMPOSER_MIN_HEIGHT;
  target.style.height = `${Math.min(
    Math.max(contentHeight, MESSAGE_COMPOSER_MIN_HEIGHT),
    MESSAGE_COMPOSER_MAX_HEIGHT,
  )}px`;
  target.style.overflowY =
    contentHeight > MESSAGE_COMPOSER_MAX_HEIGHT ? "auto" : "hidden";
}

function autoResize(event: FormEvent<HTMLTextAreaElement>) {
  const target = event.currentTarget;
  target.style.height = "auto";
  target.style.height = `${Math.min(target.scrollHeight, 160)}px`;
  target.style.overflowY = target.scrollHeight > 160 ? "auto" : "hidden";
}

function readChatStorage(key: string) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeChatStorage(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Storage can be disabled or full. Keep the in-memory chat usable.
  }
}

function persistDraft(storageKey: string, conversationId: string, draft: string) {
  try {
    const stored = JSON.parse(readChatStorage(storageKey) ?? "{}") as Record<string, unknown>;
    if (draft) stored[conversationId] = draft;
    else delete stored[conversationId];
    writeChatStorage(storageKey, JSON.stringify(stored));
  } catch {
    writeChatStorage(storageKey, draft ? JSON.stringify({ [conversationId]: draft }) : "{}");
  }
}

/**
 * Chooses which `olderMessagesCursor` survives a snapshot merge.
 *
 * Only a full-history snapshot carries a meaningful cursor. A list-only
 * snapshot loads a single message per conversation and always reports `null`
 * (see `getMessageSnapshot`), which must not be mistaken for "no older
 * messages" - treating it as authoritative would pin the cursor to `null` and
 * hide the "Load older messages" control for every conversation the user had
 * not already opened.
 *
 * Once the client holds a cursor it wins, so paginating backwards is not
 * rewound by a live snapshot that still points at the first page.
 */
function resolveOlderMessagesCursor(
  current: WorkspaceConversation,
  next: WorkspaceConversation,
) {
  if (next.historyLoaded !== true) return current.olderMessagesCursor;
  return current.olderMessagesCursor === undefined
    ? next.olderMessagesCursor
    : current.olderMessagesCursor;
}

/**
 * Drops optimistic messages that an incoming snapshot now covers.
 *
 * A confirmed send is matched on the id the send action returned. When no id
 * came back - server-side duplicate suppression, for example - sender and body
 * are matched instead so the placeholder is not orphaned.
 *
 * Messages still sending, or failed and awaiting a retry, are always kept.
 */
function retireConfirmedLocalMessages(
  current: Record<string, WorkspaceMessage[]>,
  incoming: WorkspaceConversation[],
) {
  let changed = false;
  const next: Record<string, WorkspaceMessage[]> = { ...current };
  for (const conversation of incoming) {
    const pending = current[conversation.id];
    if (!pending?.length) continue;
    const persisted = conversation.messages ?? [];
    if (!persisted.length) continue;
    const persistedIds = new Set(persisted.map((message) => message.id));
    const remaining = pending.filter((entry) => {
      if (entry.status !== "sent") return true;
      if (entry.confirmedId) return !persistedIds.has(entry.confirmedId);
      return !persisted.some(
        (message) =>
          message.senderId === entry.senderId && message.body === entry.body,
      );
    });
    if (remaining.length === pending.length) continue;
    next[conversation.id] = remaining;
    changed = true;
  }
  return changed ? next : current;
}

let localMessageSequence = 0;

/**
 * Builds a client-only message id.
 *
 * The trailing sequence guarantees uniqueness for sends issued within the same
 * millisecond, which a bare timestamp does not - colliding ids would collapse
 * two bubbles onto one React key.
 */
function createLocalMessageId() {
  localMessageSequence += 1;
  return `local-${Date.now()}-${localMessageSequence}`;
}

function mergeWorkspaceConversationSnapshots(
  current: WorkspaceConversation[],
  incoming: WorkspaceConversation[],
  messageMutations: WorkspaceMessageMutation[],
  activeConversationId: string,
  conversationList: WorkspaceConversationListSnapshot | null,
  highlightMessageId?: string,
  highlightEventId?: string,
) {
  const authoritativeIds = conversationList
    ? new Set(conversationList.ids)
    : null;
  const retainedCurrent = authoritativeIds
    ? current.filter(
        (conversation) =>
          authoritativeIds.has(conversation.id) ||
          conversation.id === activeConversationId,
      )
    : current;
  const incomingById = new Map(
    incoming.map((conversation) => [conversation.id, conversation]),
  );
  const merged = retainedCurrent.map((conversation) => {
    const next = incomingById.get(conversation.id);
    if (!next) return conversation;
    const mergedMessages = mergeWorkspaceMessages(
      conversation.messages,
      next.messages,
    );
    const mergedEvents = mergeWorkspaceEvents(conversation.events, next.events);
    // A snapshot started before proposal submission can arrive after the local
    // success event. Do not let its stale eligibility restore Make a Deal.
    const dealOffer = mergedEvents.some(
      (event) =>
        event.type === "PROPOSAL_SUBMITTED" ||
        event.type === "PROPOSAL_REVISION_SUBMITTED",
    )
      ? undefined
      : next.dealOffer;
    if (!highlightMessageId && !highlightEventId) {
      return {
        ...next,
        dealOffer,
        events: mergedEvents,
        historyLoaded:
          conversation.historyLoaded === true || next.historyLoaded === true,
        initialUnreadMessageId:
          conversation.initialUnreadMessageId === undefined
            ? next.initialUnreadMessageId
            : conversation.initialUnreadMessageId,
        messages: mergedMessages,
        olderMessagesCursor: resolveOlderMessagesCursor(conversation, next),
      };
    }
    const target = conversation.messages.find(
      (message) => message.id === highlightMessageId,
    );
    const targetEvent = conversation.events?.find(
      (event) => event.id === highlightEventId,
    );
    if (target && !mergedMessages.some((message) => message.id === target.id)) {
      mergedMessages.push(target);
    }
    if (
      targetEvent &&
      !mergedEvents.some((event) => event.id === targetEvent.id)
    ) {
      mergedEvents.push(targetEvent);
    }
    return {
      ...next,
      dealOffer,
      events: mergeWorkspaceEvents(undefined, mergedEvents),
      historyLoaded:
        conversation.historyLoaded === true || next.historyLoaded === true,
      initialUnreadMessageId:
        conversation.initialUnreadMessageId === undefined
          ? next.initialUnreadMessageId
          : conversation.initialUnreadMessageId,
      messages: mergeWorkspaceMessages([], mergedMessages),
      olderMessagesCursor: resolveOlderMessagesCursor(conversation, next),
    };
  });
  for (const conversation of incoming) {
    if (
      !retainedCurrent.some((candidate) => candidate.id === conversation.id)
    ) {
      merged.push(conversation);
    }
  }
  return sortWorkspaceConversations(
    applyWorkspaceMessageMutations(merged, messageMutations),
  );
}

function sortWorkspaceConversations(conversations: WorkspaceConversation[]) {
  return [...conversations].sort((left, right) => {
    const leftTimestamp = Date.parse(left.timestamp ?? "");
    const rightTimestamp = Date.parse(right.timestamp ?? "");
    if (Number.isFinite(leftTimestamp) && Number.isFinite(rightTimestamp)) {
      return rightTimestamp - leftTimestamp || right.id.localeCompare(left.id);
    }
    if (Number.isFinite(leftTimestamp)) return -1;
    if (Number.isFinite(rightTimestamp)) return 1;
    return 0;
  });
}

function withWorkspaceConversationSummary(
  conversation: WorkspaceConversation,
): WorkspaceConversation {
  const latestMessage = conversation.messages.at(-1);
  const latestEvent = conversation.events?.at(-1);
  const latestEventIsNewer =
    latestEvent &&
    (!latestMessage ||
      new Date(latestEvent.createdAt).getTime() >
        new Date(latestMessage.createdAt).getTime());
  if (latestEventIsNewer) {
    return {
      ...conversation,
      lastMessage: workspaceEventSummary(latestEvent.type),
      timestamp: latestEvent.createdAt,
    };
  }
  return {
    ...conversation,
    lastMessage: latestMessage?.deletedAt
      ? "Message removed"
      : (latestMessage?.body ?? "No messages yet."),
    timestamp: latestMessage?.createdAt ?? conversation.timestamp,
  };
}

function workspaceEventSummary(type: WorkspaceConversationEvent["type"]) {
  if (type === "PROPOSAL_OBJECTION_RAISED")
    return "Proposal revision requested";
  if (type === "PROPOSAL_ACCEPTED") return "Proposal accepted";
  if (type === "PROPOSAL_REJECTED") return "Proposal rejected";
  if (type === "DEAL_CREATED") return "Deal record created";
  if (type === "MILESTONE_SUBMITTED") return "Milestone delivery submitted";
  if (type === "MILESTONE_APPROVED") return "Milestone approved";
  if (type === "SIMULATED_RELEASE_RECORDED")
    return "Simulated release recorded";
  return "Proposal version submitted";
}

function applyWorkspaceMessageMutations(
  conversations: WorkspaceConversation[],
  mutations: WorkspaceMessageMutation[],
) {
  if (!mutations.length) return conversations;
  const mutationsByConversation = new Map<
    string,
    Map<string, WorkspaceMessageMutation>
  >();
  for (const mutation of mutations) {
    const byMessage =
      mutationsByConversation.get(mutation.conversationId) ??
      new Map<string, WorkspaceMessageMutation>();
    byMessage.set(mutation.id, mutation);
    mutationsByConversation.set(mutation.conversationId, byMessage);
  }

  return conversations.map((conversation) => {
    const byMessage = mutationsByConversation.get(conversation.id);
    if (!byMessage) return conversation;
    return {
      ...conversation,
      messages: conversation.messages.map((message) => {
        const mutation = byMessage.get(message.id);
        const replyMutation = message.replyTo
          ? byMessage.get(message.replyTo.id)
          : undefined;
        return {
          ...message,
          ...(mutation
            ? {
                body: mutation.body,
                deletedAt: mutation.deletedAt,
                editedAt: mutation.editedAt,
              }
            : {}),
          replyTo:
            message.replyTo && replyMutation
              ? {
                  ...message.replyTo,
                  body: replyMutation.body,
                  deletedAt: replyMutation.deletedAt,
                }
              : message.replyTo,
        };
      }),
    };
  });
}

// The server acknowledges an exact timeline entry. A newer message or event
// can arrive while that request is in flight, before effect cleanup runs.
export function hasNewerPersistedEntry(
  conversation: Pick<WorkspaceConversation, "messages" | "events">,
  acknowledgedId: string,
  acknowledgedKind: "message" | "event",
) {
  const entries = [
    ...conversation.messages.filter((message) => !message.id.startsWith("local-")).map((message) => ({ ...message, kind: "message" as const })),
    ...(conversation.events ?? []).map((event) => ({ ...event, kind: "event" as const })),
  ];
  const acknowledged = entries.find((entry) => entry.id === acknowledgedId && entry.kind === acknowledgedKind);
  if (!acknowledged) return true;
  const throughAt = Date.parse(acknowledged.createdAt);
  if (!Number.isFinite(throughAt)) return true;
  return entries.some((entry) => {
    const at = Date.parse(entry.createdAt);
    return !Number.isFinite(at) || at > throughAt || (at === throughAt && entry.id.localeCompare(acknowledgedId) > 0);
  });
}

function mergeWorkspaceMessages(
  current: WorkspaceMessage[],
  incoming: WorkspaceMessage[],
) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);

  return [...byId.values()].sort((left, right) => {
    const timeDifference =
      new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    return timeDifference || left.id.localeCompare(right.id);
  });
}

function mergeWorkspaceEvents(
  current: WorkspaceConversationEvent[] | undefined,
  incoming: WorkspaceConversationEvent[] | undefined,
) {
  const byId = new Map(
    (current ?? []).map((conversationEvent) => [
      conversationEvent.id,
      conversationEvent,
    ]),
  );
  for (const conversationEvent of incoming ?? []) {
    byId.set(conversationEvent.id, conversationEvent);
  }

  return [...byId.values()].sort((left, right) => {
    const timeDifference =
      new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    return timeDifference || left.id.localeCompare(right.id);
  });
}

function parseConversationStreamEnvelope(value: unknown): {
  conversationList: WorkspaceConversationListSnapshot | null;
  conversations: WorkspaceConversation[];
  messageMutations: WorkspaceMessageMutation[];
  mutationCursor: string | null;
  mutationHasMore: boolean;
} | null {
  const conversations = parseConversationEnvelope(value);
  if (!conversations || !value || typeof value !== "object") return null;
  const payload = value as {
    conversationList?: unknown;
    messageMutations?: unknown;
    mutationCursor?: unknown;
    mutationHasMore?: unknown;
  };
  if (
    payload.messageMutations !== undefined &&
    !Array.isArray(payload.messageMutations)
  ) {
    return null;
  }
  let conversationList: WorkspaceConversationListSnapshot | null = null;
  if (
    payload.conversationList !== undefined &&
    payload.conversationList !== null
  ) {
    if (
      typeof payload.conversationList !== "object" ||
      Array.isArray(payload.conversationList)
    ) {
      return null;
    }
    const candidate = payload.conversationList as {
      ids?: unknown;
      nextCursor?: unknown;
    };
    if (
      !Array.isArray(candidate.ids) ||
      candidate.ids.length > 50 ||
      !candidate.ids.every((id) => typeof id === "string") ||
      !(
        candidate.nextCursor === null ||
        typeof candidate.nextCursor === "string"
      )
    ) {
      return null;
    }
    conversationList = {
      ids: candidate.ids,
      nextCursor: candidate.nextCursor,
    };
  }
  const messageMutations = (payload.messageMutations ?? []).flatMap(
    (candidate): WorkspaceMessageMutation[] => {
      if (
        !candidate ||
        typeof candidate !== "object" ||
        Array.isArray(candidate)
      ) {
        return [];
      }
      const mutation = candidate as Partial<WorkspaceMessageMutation>;
      if (
        typeof mutation.id !== "string" ||
        typeof mutation.conversationId !== "string" ||
        typeof mutation.body !== "string" ||
        !(
          mutation.deletedAt === null || typeof mutation.deletedAt === "string"
        ) ||
        !(mutation.editedAt === null || typeof mutation.editedAt === "string")
      ) {
        return [];
      }
      return [mutation as WorkspaceMessageMutation];
    },
  );

  return {
    conversationList,
    conversations,
    messageMutations,
    mutationHasMore: payload.mutationHasMore === true,
    mutationCursor:
      typeof payload.mutationCursor === "string"
        ? payload.mutationCursor
        : null,
  };
}

function parseRealtimeMessageEnvelope(
  value: unknown,
): WorkspaceRealtimeMessageEnvelope | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as Partial<WorkspaceRealtimeMessageEnvelope>;
  if (
    typeof payload.conversationId !== "string" ||
    typeof payload.messageId !== "string" ||
    !["INSERT", "UPDATE", "DELETE"].includes(payload.operation ?? "")
  ) {
    return null;
  }
  if (payload.operation === "DELETE") {
    return { ...payload, message: null } as WorkspaceRealtimeMessageEnvelope;
  }
  const message = payload.message as
    | Partial<WorkspaceMessage>
    | null
    | undefined;
  if (
    !message ||
    typeof message.id !== "string" ||
    message.id !== payload.messageId ||
    typeof message.body !== "string" ||
    typeof message.createdAt !== "string" ||
    typeof message.senderId !== "string" ||
    typeof message.senderName !== "string"
  ) {
    return null;
  }
  return payload as WorkspaceRealtimeMessageEnvelope;
}

function parseMessagePageEnvelope(value: unknown): {
  items: WorkspaceMessage[];
  nextCursor: string | null;
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as { items?: unknown; nextCursor?: unknown };
  if (!Array.isArray(payload.items)) return null;

  const items = payload.items.flatMap((candidate) => {
    if (
      !candidate ||
      typeof candidate !== "object" ||
      Array.isArray(candidate)
    ) {
      return [];
    }
    const message = candidate as Partial<WorkspaceMessage>;
    if (
      typeof message.id !== "string" ||
      typeof message.body !== "string" ||
      typeof message.createdAt !== "string" ||
      typeof message.senderId !== "string" ||
      typeof message.senderName !== "string"
    ) {
      return [];
    }
    return [message as WorkspaceMessage];
  });

  return {
    items,
    nextCursor:
      typeof payload.nextCursor === "string" ? payload.nextCursor : null,
  };
}

function parseConversationEnvelope(
  value: unknown,
): WorkspaceConversation[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const conversations = (value as { conversations?: unknown }).conversations;
  if (!Array.isArray(conversations)) return null;

  return conversations.flatMap((candidate) => {
    if (
      !candidate ||
      typeof candidate !== "object" ||
      Array.isArray(candidate)
    ) {
      return [];
    }
    const conversation = candidate as Partial<WorkspaceConversation>;
    if (
      typeof conversation.id !== "string" ||
      typeof conversation.participantName !== "string" ||
      !Array.isArray(conversation.messages)
    ) {
      return [];
    }
    const messages = conversation.messages.filter(
      (message): message is WorkspaceMessage =>
        Boolean(message) &&
        typeof message.id === "string" &&
        typeof message.body === "string" &&
        typeof message.createdAt === "string" &&
        typeof message.senderId === "string" &&
        typeof message.senderName === "string",
    );
    const events = Array.isArray(conversation.events)
      ? conversation.events.filter(
          (event): event is WorkspaceConversationEvent =>
            Boolean(event) &&
            typeof event.id === "string" &&
            typeof event.createdAt === "string" &&
            isConversationEventType(event.type) &&
            Boolean(event.snapshot) &&
            typeof event.snapshot === "object" &&
            !Array.isArray(event.snapshot),
        )
      : undefined;

    return [{ ...conversation, events, messages } as WorkspaceConversation];
  });
}

function parseConversationPageEnvelope(value: unknown): {
  items: WorkspaceConversation[];
  nextCursor: string | null;
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as { conversations?: unknown; nextCursor?: unknown };
  const items = parseConversationEnvelope(value);
  if (!Array.isArray(payload.conversations) || !items) return null;

  return {
    items,
    nextCursor:
      typeof payload.nextCursor === "string" ? payload.nextCursor : null,
  };
}

function isConversationEventType(
  value: unknown,
): value is WorkspaceConversationEvent["type"] {
  return [
    "PROPOSAL_SUBMITTED",
    "PROPOSAL_OBJECTION_RAISED",
    "PROPOSAL_REVISION_CREATED",
    "PROPOSAL_REVISION_SUBMITTED",
    "PROPOSAL_ACCEPTED",
    "PROPOSAL_REJECTED",
    "DEAL_CREATED",
    "DEAL_STATUS_CHANGED",
    "MILESTONE_SUBMITTED",
    "MILESTONE_APPROVED",
    "SIMULATED_RELEASE_RECORDED",
  ].includes(value as WorkspaceConversationEvent["type"]);
}

function toReplyPreview(message: WorkspaceMessage): ReplyPreview {
  return {
    body: message.body,
    deletedAt: message.deletedAt,
    id: message.id,
    senderId: message.senderId,
    senderName: message.senderName,
  };
}

function messageExcerpt(message: ReplyPreview | WorkspaceMessage) {
  if (message.deletedAt) return "Original message unavailable";
  const normalized = message.body.replace(/\s+/g, " ").trim();
  if (!normalized) return "Original message unavailable";
  return normalized.length > 96 ? `${normalized.slice(0, 96)}...` : normalized;
}

function TypingPresence({ typing, until, fallback }: { typing: boolean; until?: string | null; fallback: string }) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!typing) return;
    const remaining = until ? Date.parse(until) - Date.now() : 7_000;
    const duration = Number.isFinite(remaining) ? Math.max(0, Math.min(7_000, remaining)) : 7_000;
    const timer = window.setTimeout(() => setExpired(true), duration);
    return () => window.clearTimeout(timer);
  }, [typing, until]);
  return typing && !expired ? "typing…" : fallback;
}

function presenceLabel(presence?: "hidden" | "online" | "recent" | "offline") {
  if (presence === "online") return "Online";
  if (presence === "recent") return "Recently active";
  return null;
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function formatMessageTime(
  value: string | undefined,
  useBrowserFormatting: boolean,
) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(useBrowserFormatting ? undefined : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: useBrowserFormatting ? undefined : "UTC",
  }).format(date);
}

function formatConversationTime(
  value: string | undefined,
  useBrowserFormatting: boolean,
) {
  if (!value) return "new";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  if (!useBrowserFormatting) {
    return new Intl.DateTimeFormat("en-US", {
      day: "2-digit",
      month: "short",
      timeZone: "UTC",
    }).format(date);
  }

  const now = new Date();
  const today = getCalendarDayStart(now, true);
  const thatDay = getCalendarDayStart(date, true);
  const dayDiff = Math.round((today - thatDay) / 86_400_000);

  if (dayDiff === 0) return formatMessageTime(value, true);
  if (dayDiff === 1) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short",
  }).format(date);
}

function shouldShowDateSeparator(
  previous: string | undefined,
  current: string,
  useBrowserFormatting: boolean,
) {
  if (!previous) return true;
  const previousDate = new Date(previous);
  const currentDate = new Date(current);
  if (
    Number.isNaN(previousDate.getTime()) ||
    Number.isNaN(currentDate.getTime())
  ) {
    return false;
  }
  return (
    getCalendarDayStart(previousDate, useBrowserFormatting) !==
    getCalendarDayStart(currentDate, useBrowserFormatting)
  );
}

function getSnapshotString(snapshot: Record<string, unknown>, key: string) {
  const value = snapshot[key];
  return typeof value === "string" ? value : null;
}

function getSnapshotNumber(snapshot: Record<string, unknown>, key: string) {
  const value = snapshot[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatEventType(value: WorkspaceConversationEvent["type"]) {
  return value
    .toLocaleLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toLocaleUpperCase() + part.slice(1))
    .join(" ");
}

function formatMessageDay(value: string, useBrowserFormatting: boolean) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Conversation";
  if (!useBrowserFormatting) {
    return new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
      year: "numeric",
    }).format(date);
  }

  const now = new Date();
  const today = getCalendarDayStart(now, true);
  const messageDay = getCalendarDayStart(date, true);
  const dayDiff = Math.round((today - messageDay) / 86_400_000);
  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  }).format(date);
}

function getCalendarDayStart(date: Date, useBrowserFormatting: boolean) {
  if (!useBrowserFormatting) {
    return Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
    );
  }
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

function formatMinorMoney(
  value: string,
  currency: string,
  useBrowserFormatting: boolean,
) {
  try {
    const amount = Number(BigInt(value)) / 100;
    return new Intl.NumberFormat(useBrowserFormatting ? undefined : "en-US", {
      currency,
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
      style: "currency",
    }).format(amount);
  } catch {
    return `${currency} ${value}`;
  }
}

function MessageStateIcon({ message }: { message: WorkspaceMessage }) {
  if (message.status === "sending") {
    return <Clock3 aria-label="Sending" size={13} />;
  }
  if (message.status === "failed") {
    return <span aria-label="Failed">Failed</span>;
  }
  if (message.readByOtherParticipants) {
    return (
      <CheckCheck aria-label="Read" className="text-[color:var(--px-primary-ink)]" size={14} />
    );
  }
  return <Check aria-label="Sent" size={13} />;
}
