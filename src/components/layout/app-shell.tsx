"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CurrentUser } from "@/lib/auth/session";

import {
  DashboardSidebar,
  SidebarNavigation,
} from "@/components/dashboard/dashboard-sidebar";
import { DashboardTopbar } from "@/components/dashboard/dashboard-topbar";
import { AnimatedBackground } from "@/components/dashboard/animated-background";
import { BrandLogo } from "@/components/brand-logo";
import { AppScrollRestoration } from "@/components/layout/app-scroll-restoration";
import { PresenceHeartbeat } from "@/components/layout/presence-heartbeat";
import { AuthenticatedMobileNav } from "@/components/navigation/authenticated-mobile-nav";
import { SoftwareKeyboardProvider } from "@/components/layout/software-keyboard-provider";
import { PwaActivityBadge } from "@/components/pwa/activity-badge";
import { ActivityBanners } from "@/components/notifications/activity-banners";
import { WelcomeGuide } from "@/components/onboarding/welcome-guide";
import { isImmersiveRoute } from "@/lib/navigation/immersive-routes";
import type { UnreadCounts } from "@/lib/data/unread-counts";
import { ACTIVITY_VIEWER_HEADER, retryDelayMs, unreadChannelName } from "@/lib/notifications/polling";

export function AppShell({
  children,
  unreadCounts,
  user,
}: {
  children: ReactNode;
  unreadCounts: UnreadCounts;
  user: CurrentUser;
}) {
  const serverUnreadKey = JSON.stringify(unreadCounts);
  const [liveUnreadState, setLiveUnreadState] = useState({
    counts: unreadCounts,
    serverKey: serverUnreadKey,
    viewerId: user.id,
  });
  const liveUnreadCounts =
    liveUnreadState.viewerId === user.id && liveUnreadState.serverKey === serverUnreadKey
      ? liveUnreadState.counts
      : unreadCounts;
  const pathname = usePathname();
  const homeRoute = pathname === "/app";
  const messagesRoute = pathname === "/app/messages" || pathname.startsWith("/app/messages/");
  const immersive = isImmersiveRoute(pathname);
  const directMessageConversation = immersive === "mobile-conversation";
  const distractionFreeCreate = immersive === "distraction-free";

  useEffect(() => {
    document.documentElement.classList.toggle(
      "ptahx-distraction-free-active",
      distractionFreeCreate,
    );
    // The guide is a sibling of the shell so conversation state must be
    // exposed at the document root for the guide's occlusion rule to apply.
    document.documentElement.classList.toggle(
      "ptahx-mobile-conversation-route",
      directMessageConversation,
    );
    return () => {
      document.documentElement.classList.remove("ptahx-distraction-free-active");
      document.documentElement.classList.remove("ptahx-mobile-conversation-route");
    };
  }, [distractionFreeCreate, directMessageConversation]);

  useEffect(() => {
    let stopped = false;
    let refreshSequence = 0;
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(unreadChannelName(user.id))
        : null;

    let pollInFlight = false;
    let nextAttempt = 0;
    let failures = 0;
    const controller = new AbortController();
    const refresh = async () => {
      // The server already rendered the initial badges. Poll only when
      // someone can see them and there is a working network; hidden tabs
      // should not issue redundant database aggregates on Supabase Free.
      if (stopped || pollInFlight || document.visibilityState !== "visible" || !navigator.onLine || Date.now() < nextAttempt) return;
      pollInFlight = true;
      nextAttempt = Date.now() + 3000;
      const sequence = ++refreshSequence;
      try {
        const response = await fetch("/api/unread-counts", {
          cache: "no-store",
          signal: controller.signal,
          headers: { [ACTIVITY_VIEWER_HEADER]: user.id },
        });
        if (stopped) return;
        if (response.status === 401 || response.status === 409) {
          stopped = true;
          setLiveUnreadState({ counts: { generalActivity: 0, pendingConnectionRequests: 0, unreadConversations: 0, unreadNews: 0 }, serverKey: serverUnreadKey, viewerId: user.id });
          return;
        }
        if (!response.ok) { nextAttempt = Date.now() + retryDelayMs(++failures, response.headers.get("Retry-After")); return; }
        if (response.headers.get(ACTIVITY_VIEWER_HEADER) !== user.id) { nextAttempt = Date.now() + retryDelayMs(++failures); return; }
        failures = 0;
        const nextCounts = (await response.json()) as UnreadCounts;
        if (stopped || sequence !== refreshSequence) return;
        setLiveUnreadState({ counts: nextCounts, serverKey: serverUnreadKey, viewerId: user.id });
        channel?.postMessage(nextCounts);
      } catch {
        if (!stopped) nextAttempt = Date.now() + retryDelayMs(++failures);
        // Existing server-rendered counts remain visible until the next successful refresh.
      } finally {
        pollInFlight = false;
      }
    };

    channel?.addEventListener(
      "message",
      (event: MessageEvent<UnreadCounts>) => {
        if (!stopped && event.data && ["generalActivity", "pendingConnectionRequests", "unreadConversations", "unreadNews"].every((key) => Number.isSafeInteger(event.data[key as keyof UnreadCounts]) && event.data[key as keyof UnreadCounts] >= 0)) {
          refreshSequence += 1;
          setLiveUnreadState({
            counts: event.data,
            serverKey: serverUnreadKey,
            viewerId: user.id,
          });
        }
      },
    );
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onRefresh = () => { void refresh(); };
    const pollIfAllowed = () => {
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
      if (!connection?.saveData) void refresh();
    };
    window.addEventListener("focus", onRefresh);
    window.addEventListener("online", onRefresh);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("ptahx-unread-refresh", onRefresh);
    // Most badges update immediately through SSE, BroadcastChannel or local
    // actions. Once-a-minute polling is a fallback, not a second realtime feed.
    const interval = window.setInterval(pollIfAllowed, 60_000);

    return () => {
      stopped = true;
      controller.abort();
      refreshSequence += 1;
      channel?.close();
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener("online", onRefresh);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("ptahx-unread-refresh", onRefresh);
      window.clearInterval(interval);
    };
  }, [serverUnreadKey, user.id]);

  return (
    <SoftwareKeyboardProvider>
      <div
        className={`ptahx-shell relative flex h-dvh overflow-hidden bg-[color:var(--px-page)] text-[color:var(--px-text)] transition-colors duration-200 ${homeRoute ? "ptahx-home-page" : ""} ${messagesRoute ? "ptahx-messages-page" : ""} ${directMessageConversation ? "ptahx-mobile-conversation-active" : ""} ${distractionFreeCreate ? "ptahx-distraction-free" : ""}`}
      >
        <a
          className="ptahx-skip-link rounded-lg bg-[color:var(--px-primary)] px-4 py-2 text-sm font-bold text-white shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          href="#main-content"
        >
          Skip to main content
        </a>
        <AnimatedBackground />
        <PresenceHeartbeat />
        <DashboardSidebar
          badges={liveUnreadCounts}
          featureDirectory
          userRoles={user.roles}
        />

        <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden">
          <DashboardTopbar
            featureDirectory
            secondaryMenu
            unreadCounts={liveUnreadCounts}
            user={user}
          />

          <main
            className="dashboard-main min-h-0 flex-1 overflow-y-auto px-4 pt-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--px-focus)] sm:px-6 sm:pt-6 lg:px-8 lg:pt-8"
            id="main-content"
            tabIndex={-1}
          >
            <AppScrollRestoration />
            <div className="dashboard-content mx-auto max-w-[1480px]">
              {children}
            </div>
          </main>
        </div>
        <AuthenticatedMobileNav
          unreadCounts={liveUnreadCounts}
          userRoles={user.roles}
        />
      </div>
      <PwaActivityBadge key={`badge:${user.id}`} counts={liveUnreadCounts} />
      <ActivityBanners key={`activity:${user.id}`} userId={user.id} />
      <WelcomeGuide key={user.id} showWelcome={!user.onboardingDismissedAt} accountCreatedAtMs={user.createdAt?.getTime() ?? null} />
    </SoftwareKeyboardProvider>
  );
}

export function MobileDashboardDrawer({
  badges,
  open,
  onClose,
  userRoles,
}: {
  badges: UnreadCounts;
  open: boolean;
  onClose: () => void;
  userRoles: readonly string[];
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 lg:hidden" />
        <Dialog.Content className="ptahx-sidebar fixed inset-y-0 left-0 z-50 flex h-full w-[min(20rem,calc(100vw-2rem))] flex-col border-r border-white/10 p-4 shadow-2xl focus:outline-none lg:hidden">
          <Dialog.Title className="sr-only">Navigation menu</Dialog.Title>
          <div className="flex h-14 shrink-0 items-center justify-between">
            <Dialog.Close asChild>
              <Link aria-label="PtahX Home" href="/app">
                <BrandLogo
                  className="h-9 drop-shadow-[0_2px_8px_rgba(255,255,255,0.12)]"
                  dark
                />
              </Link>
            </Dialog.Close>
            <Dialog.Close asChild>
              <button
                className="flex h-11 w-11 items-center justify-center rounded-full text-[color:var(--px-text-muted)] transition-colors hover:bg-[color:var(--px-surface-soft)] hover:text-[color:var(--px-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                aria-label="Close navigation menu"
                type="button"
              >
                <X aria-hidden size={20} />
              </button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pb-4 pt-4">
            <SidebarNavigation
              badges={badges}
              onNavigate={onClose}
              userRoles={userRoles}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
