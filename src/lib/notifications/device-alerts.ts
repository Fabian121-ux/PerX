"use client";

import { useSyncExternalStore } from "react";

const preferenceKey = "ptahx-device-alerts";
const preferenceEvent = "ptahx-device-alerts-changed";
let fallback = false;

export function deviceAlertsSupported() {
  return typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator && window.isSecureContext;
}
export function deviceAlertsEnabled() {
  if (!deviceAlertsSupported() || Notification.permission !== "granted") return false;
  try { return localStorage.getItem(preferenceKey) === "true"; }
  catch { return fallback; }
}
export function setDeviceAlertsEnabled(value: boolean) {
  fallback = value;
  try { localStorage.setItem(preferenceKey, String(value)); } catch { /* browser storage unavailable */ }
  window.dispatchEvent(new Event(preferenceEvent));
  if (!value) void clearDeviceAlerts();
}
function subscribe(callback: () => void) {
  window.addEventListener(preferenceEvent, callback);
  window.addEventListener("storage", callback);
  window.addEventListener("focus", callback);
  return () => {
    window.removeEventListener(preferenceEvent, callback);
    window.removeEventListener("storage", callback);
    window.removeEventListener("focus", callback);
  };
}
export function useDeviceAlertsEnabled() {
  return useSyncExternalStore(subscribe, deviceAlertsEnabled, () => false);
}
export function useDeviceAlertsSupported() {
  return useSyncExternalStore(subscribe, deviceAlertsSupported, () => false);
}
const tag = "ptahx-background-activity";

export async function showDeviceActivity(test = false) {
  if (!deviceAlertsEnabled()) return false;
  // Do not wait indefinitely for an uninstalled or waiting worker.
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration?.active) return false;
  if (!deviceAlertsEnabled() || (!test && document.visibilityState === "visible")) return false;
  await registration.showNotification("PtahX", {
    body: test ? "Device notifications are enabled." : "You have new activity. Open PtahX to view it.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag,
    silent: true,
    data: { type: "ptahx-activity" },
  });
  return true;
}

export async function clearDeviceAlerts() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const notifications = await registration?.getNotifications({ tag });
    notifications?.forEach((notification) => notification.close());
  } catch { /* notifications are an optional enhancement */ }
}
