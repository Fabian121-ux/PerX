"use client";

import { ACTIVITY_VIEWER_HEADER } from "./polling";

function decodePublicKey(value: string): ArrayBuffer {
  if (!/^[A-Za-z0-9_-]{87}$/.test(value)) throw new Error("Invalid push configuration");
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/") + "=");
  if (binary.length !== 65 || binary.charCodeAt(0) !== 4) throw new Error("Invalid push configuration");
  const key = new Uint8Array(65);
  for (let index = 0; index < key.length; index++) key[index] = binary.charCodeAt(index);
  return key.buffer;
}

export function closedAppPushSupported() {
  return typeof window !== "undefined" && window.isSecureContext &&
    "Notification" in window && "PushManager" in window && "serviceWorker" in navigator;
}

async function requestSubscription(userId: string, method: "POST" | "DELETE", body?: unknown) {
  return fetch("/api/push-subscription", {
    method, cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(10_000),
    headers: { [ACTIVITY_VIEWER_HEADER]: userId, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

// Invoke only from an explicit user action. Never silently subscribe on load.
export async function enableClosedAppPush(userId: string, publicKey: string) {
  if (!closedAppPushSupported()) return "unsupported" as const;
  const applicationServerKey = decodePublicKey(publicKey);
  if (await Notification.requestPermission() !== "granted") return "permission-denied" as const;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration?.active) return "worker-unavailable" as const;
  const prior = await registration.pushManager.getSubscription();
  if (prior) {
    const actual = prior.options.applicationServerKey;
    if (!actual || new Uint8Array(actual).length !== 65 ||
        !new Uint8Array(actual).every((byte, index) => byte === new Uint8Array(applicationServerKey)[index])) {
      return "key-changed" as const;
    }
  }
  const subscription = prior ?? await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey,
  });
  let registered = false;
  try {
    const response = await requestSubscription(userId, "POST", subscription.toJSON());
    if (response.status === 409) return "conflict" as const;
    if (!response.ok || (await response.json()).registered !== true) return "unavailable" as const;
    registered = true;
    return "registered" as const;
  } finally {
    // Never unsubscribe an existing device belonging to another session.
    if (!registered && !prior) await subscription.unsubscribe().catch(() => false);
  }
}

export async function disableClosedAppPush(userId: string) {
  // Revoke server eligibility first; failure must not be reported as disabled.
  const response = await requestSubscription(userId, "DELETE");
  if (!response.ok || (await response.json()).revoked !== true) return false;
  // Do not unsubscribe the shared browser endpoint here: the server has
  // revoked this session, not proved ownership of the current browser endpoint.
  // A later explicit enrollment can reuse that endpoint if no owner exists.
  return true;
}
