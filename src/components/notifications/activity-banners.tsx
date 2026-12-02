"use client";

import { Bell, MessageSquare, Newspaper, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { NotificationActionLink } from "@/components/notifications/notification-action-link";
import { useActivityBannersEnabled, useConnectionPostAlertsEnabled } from "@/components/notifications/activity-banner-preference";
import { clearDeviceAlerts, showDeviceActivity, useDeviceAlertsEnabled } from "@/lib/notifications/device-alerts";
import { ACTIVITY_VIEWER_HEADER, retryDelayMs } from "@/lib/notifications/polling";
import { ACTIVITY_POLL_MS, collectNewActivity, isCurrentActivityDestination, type ActivityBanner, type ActivityBannerSnapshot } from "@/lib/notifications/activity-banners";

export function ActivityBanners({ userId }: { userId: string }) {
  const enabled = useActivityBannersEnabled();
  const device = useDeviceAlertsEnabled();
  const posts = useConnectionPostAlertsEnabled();
  return enabled || device ? <ActivityBannerFeed key={`${userId}:${enabled}:${device}:${posts}`} userId={userId} foreground={enabled} device={device} posts={posts} /> : null;
}

function ActivityBannerFeed({ userId, foreground, device, posts }: { userId: string; foreground: boolean; device: boolean; posts: boolean }) {
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  const [queue, setQueue] = useState<ActivityBanner[]>([]);
  const [pausedId, setPausedId] = useState<string | null>(null);

  useEffect(() => { pathRef.current = pathname; }, [pathname]);
  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let notificationSeen: Set<string> | null = null;
    let postsSeen: Set<string> | null = null;
    let controller: AbortController | null = null;
    let lastStart = 0;
    let failures = 0;
    let retryAt = 0;
    async function refresh() {
      if (stopped || inFlight || Date.now() < retryAt || (!device && document.visibilityState !== "visible") || !navigator.onLine || Date.now() - lastStart < (document.visibilityState === "visible" ? 3000 : 60_000)) return;
      inFlight = true;
      lastStart = Date.now();
      controller = new AbortController();
      try {
        const response = await fetch(posts ? "/api/activity-banners" : "/api/activity-banners?posts=0", { cache: "no-store", signal: controller.signal, headers: { [ACTIVITY_VIEWER_HEADER]: userId } });
        if (stopped) return;
        if (response.status === 401 || response.status === 409) { stopped = true; setQueue([]); void clearDeviceAlerts(); return; }
        if (!response.ok) { retryAt = Date.now() + retryDelayMs(++failures, response.headers.get("Retry-After")); return; }
        if (response.headers.get(ACTIVITY_VIEWER_HEADER) !== userId) { setQueue([]); retryAt = Date.now() + retryDelayMs(++failures); return; }
        const data = await response.json() as ActivityBannerSnapshot;
        if (stopped || (!device && document.visibilityState !== "visible")) return;
        if (data.notifications === null || (posts && data.posts === null)) {
          retryAt = Date.now() + retryDelayMs(++failures);
        } else { failures = 0; retryAt = 0; }
        const notifications = collectNewActivity(data.notifications, notificationSeen, document.visibilityState === "visible" ? pathRef.current : "");
        const postActivity = collectNewActivity(data.posts, postsSeen, document.visibilityState === "visible" ? pathRef.current : "");
        notificationSeen = notifications.seen;
        postsSeen = postActivity.seen;
        const fresh = [...notifications.fresh, ...postActivity.fresh];
        if (document.visibilityState === "visible" && foreground) {
          const validIds = new Set([...(data.notifications ?? []), ...(data.posts ?? [])].map((item) => item.id));
          setQueue((old) => [...fresh, ...old.filter((item) => {
            const sourceUnavailable = item.kind === "post" ? data.posts === null : data.notifications === null;
            return (sourceUnavailable || validIds.has(item.id)) && !fresh.some((next) => next.id === item.id);
          })].slice(0, 3));
        }
        if (fresh.length) {
          if (device && document.visibilityState !== "visible") {
            void showDeviceActivity().catch(() => {});
          }
          window.dispatchEvent(new Event("ptahx-unread-refresh"));
        }
      } catch {
        if (!stopped) retryAt = Date.now() + retryDelayMs(++failures);
        // Quietly recover after network errors, keeping the app usable.
      } finally { inFlight = false; }
    }
    const onResume = () => {
      if (device && document.visibilityState === "visible") void clearDeviceAlerts();
      void refresh();
    };
    // Small jitter prevents all resumed clients hitting the API together.
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const interval = window.setInterval(() => void refresh(), (connection?.saveData ? 60_000 : ACTIVITY_POLL_MS) + Math.floor(Math.random() * 5000));
    const onActivity = () => { if (Date.now() - lastStart >= 10_000) void refresh(); };
    window.addEventListener("ptahx-unread-refresh", onActivity);
    window.addEventListener("focus", onResume);
    window.addEventListener("online", onResume);
    document.addEventListener("visibilitychange", onResume);
    void refresh();
    return () => {
      stopped = true;
      controller?.abort();
      if (device) void clearDeviceAlerts();
      window.clearInterval(interval);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onResume);
      window.removeEventListener("ptahx-unread-refresh", onActivity);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [userId, foreground, device, posts]);

  const visibleQueue = queue.filter((item) => !isCurrentActivityDestination(pathname, item.href));
  const current = visibleQueue[0];
  const currentId = current?.id;
  const paused = pausedId === currentId;
  useEffect(() => {
    if (!currentId || paused) return;
    const timeout = window.setTimeout(() => setQueue((old) => old.filter((item) => item.id !== currentId)), 12_000);
    return () => window.clearTimeout(timeout);
  }, [currentId, paused]);
  const dismiss = (id: string) => { setPausedId(null); setQueue((old) => old.filter((item) => item.id !== id)); };
  // Never obscure the modal guide (z120), account menus, or chat composer.
  const Icon = current?.kind === "message" ? MessageSquare : current?.kind === "post" ? Newspaper : Bell;
  return (
    <div className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+4.25rem)] z-40 sm:inset-x-auto sm:right-5 sm:top-20 sm:w-96">
      <div aria-live="polite" aria-atomic="true" className="sr-only">{current ? `${current.title}. ${current.body}` : ""}</div>
      {current ? <div key={current.id} onMouseEnter={() => setPausedId(current.id)} onMouseLeave={() => setPausedId(null)} onFocusCapture={() => setPausedId(current.id)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPausedId(null); }} className="pointer-events-auto rounded-2xl border border-[color:var(--px-border-strong)] bg-[color:var(--px-surface)] p-3 text-[color:var(--px-text)] shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]"><Icon size={20} aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[color:var(--px-text-muted)]">PtahX · New activity{visibleQueue.length > 1 ? ` · +${visibleQueue.length - 1}` : ""}</p>
            <p className="mt-1 break-words text-sm font-bold">{current.title}</p>
            <p className="mt-1 break-words text-sm text-[color:var(--px-text-muted)]">{current.body}</p>
          </div>
          <button type="button" aria-label="Dismiss activity alert" onClick={() => dismiss(current.id)} className="grid size-11 shrink-0 place-items-center rounded-xl text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><X aria-hidden size={18} /></button>
        </div>
        <div className="mt-2 flex justify-end gap-2">
          <Link href="/app/notifications" prefetch={false} onClick={() => dismiss(current.id)} className="inline-flex min-h-11 items-center rounded-xl px-3 text-xs font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-hover)]">All notifications</Link>
          {current.notificationId ? <NotificationActionLink notificationId={current.notificationId} href={current.href} onOpen={() => dismiss(current.id)} className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--px-primary)] px-4 text-sm font-bold text-white">Open</NotificationActionLink> : <Link prefetch={false} href={current.href} onClick={() => dismiss(current.id)} className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--px-primary)] px-4 text-sm font-bold text-white">View post</Link>}
        </div>
      </div> : null}
    </div>
  );
}
