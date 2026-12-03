"use client";

import { useEffect } from "react";

export function PresenceHeartbeat() {
  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let lastAttempt = 0;

    const sendHeartbeat = () => {
      if (stopped || document.visibilityState !== "visible" || !navigator.onLine) return;
      if (inFlight || Date.now() - lastAttempt < 60_000) return;
      inFlight = true;
      lastAttempt = Date.now();
      fetch("/api/presence/heartbeat", {
        cache: "no-store",
        method: "POST",
      }).catch(() => undefined).finally(() => { inFlight = false; });
    };

    sendHeartbeat();
    const interval = window.setInterval(sendHeartbeat, 120_000);
    document.addEventListener("visibilitychange", sendHeartbeat);

    return () => {
      stopped = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", sendHeartbeat);
    };
  }, []);

  return null;
}
