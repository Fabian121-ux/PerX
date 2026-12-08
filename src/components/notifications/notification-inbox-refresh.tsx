"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ACTIVITY_POLL_MS } from "@/lib/notifications/activity-banners";

export function NotificationInboxRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  useEffect(() => { busy.current = pending; }, [pending]);

  useEffect(() => {
    let lastRefresh = Date.now();
    let stopped = false;
    const refresh = () => {
      if (stopped || busy.current || document.visibilityState !== "visible" ||
          !navigator.onLine || Date.now() - lastRefresh < 3000) return;
      lastRefresh = Date.now();
      busy.current = true;
      startTransition(() => router.refresh());
    };
    // Only the mounted inbox refreshes. Keep filters/cursor and current page;
    // no full navigation, no hidden-tab traffic, no independent worker.
    const timer = window.setInterval(refresh, ACTIVITY_POLL_MS);
    window.addEventListener("ptahx-inbox-refresh", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("ptahx-inbox-refresh", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, startTransition]);

  return null;
}
