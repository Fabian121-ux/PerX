"use client";

import { useSyncExternalStore } from "react";

const key = "ptahx-activity-banners-enabled";
const eventName = "ptahx-banner-preference";
let fallback = true;
const postsKey = "ptahx-connection-post-alerts-enabled";
let postsFallback = true;
function postsSnapshot() {
  try { const value = window.localStorage.getItem(postsKey); return value === null ? postsFallback : value !== "false"; }
  catch { return postsFallback; }
}
export function useConnectionPostAlertsEnabled() { return useSyncExternalStore(subscribe, postsSnapshot, serverSnapshot); }

function subscribe(callback: () => void) {
  window.addEventListener(eventName, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(eventName, callback);
    window.removeEventListener("storage", callback);
  };
}
function snapshot() {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value !== "false";
  } catch {
    return fallback;
  }
}
function serverSnapshot() { return true; }

export function useActivityBannersEnabled() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export function ActivityBannerPreference() {
  const enabled = useActivityBannersEnabled();
  const posts = useConnectionPostAlertsEnabled();
  return (
    <div className="grid gap-2">
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[color:var(--px-border)] p-3">
      <input type="checkbox" checked={enabled} onChange={(event) => {
        fallback = event.target.checked;
        try { window.localStorage.setItem(key, String(fallback)); } catch { /* in-memory preference */ }
        window.dispatchEvent(new Event(eventName));
      }} className="mt-1 size-5 shrink-0 accent-[color:var(--px-primary)]" />
      <span><span className="block text-sm font-bold text-[color:var(--px-text)]">On-screen activity alerts</span><span className="mt-1 block text-sm text-[color:var(--px-text-muted)]">Show new message, connection post and important activity banners while PtahX is open. Saved on this browser.</span></span>
    </label>
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[color:var(--px-border)] p-3">
      <input type="checkbox" checked={posts} onChange={(event) => {
        postsFallback = event.target.checked;
        try { window.localStorage.setItem(postsKey, String(postsFallback)); } catch { /* in-memory preference */ }
        window.dispatchEvent(new Event(eventName));
      }} className="mt-1 size-5 shrink-0 accent-[color:var(--px-primary)]" />
      <span><span className="block text-sm font-bold text-[color:var(--px-text)]">Connection post alerts</span><span className="mt-1 block text-sm text-[color:var(--px-text-muted)]">Include new posts in activity banners and background-tab alerts. Turn off to receive only personal activity alerts. Saved on this browser.</span></span>
    </label>
    </div>
  );
}
