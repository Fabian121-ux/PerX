"use client";

import { useEffect } from "react";
import type { UnreadCounts } from "@/lib/data/unread-counts";

export function hasUnreadActivity(counts: UnreadCounts) {
  return Object.values(counts).some((count) => Number.isFinite(count) && count > 0);
}

export function PwaActivityBadge({ counts }: { counts: UnreadCounts }) {
  const unread = hasUnreadActivity(counts);
  useEffect(() => {
    if (!("setAppBadge" in navigator) || !("clearAppBadge" in navigator)) return;
    const update = () => {
      if (document.visibilityState !== "visible") return;
      // Use a dot rather than an inaccurate sum of overlapping unread buckets.
      void (unread ? navigator.setAppBadge() : navigator.clearAppBadge()).catch(() => {});
    };
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, [unread]);
  useEffect(() => () => {
    if ("clearAppBadge" in navigator) void navigator.clearAppBadge().catch(() => {});
  }, []);
  return null;
}
