// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { disableClosedAppPush, enableClosedAppPush } from "@/lib/notifications/push-enrollment-client";

const bytes = new Uint8Array(65);
bytes[0] = 4;
const publicKey = Buffer.from(bytes).toString("base64url");
const requestPermission = vi.fn();
const fetchMock = vi.fn();
const unsubscribe = vi.fn();
const getSubscription = vi.fn();
const subscribe = vi.fn();
const getRegistration = vi.fn();
const existing = { options: { applicationServerKey: bytes.buffer }, toJSON: () => ({ endpoint: "fixture" }), unsubscribe };

describe("explicit browser push opt-in", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("Notification", { requestPermission });
    vi.stubGlobal("PushManager", function PushManager() {});
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration } });
    requestPermission.mockResolvedValue("granted");
    getRegistration.mockResolvedValue({ active: {}, pushManager: { getSubscription, subscribe } });
    getSubscription.mockResolvedValue(null);
    subscribe.mockResolvedValue(existing);
    unsubscribe.mockResolvedValue(true);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ registered: true })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("requests permission explicitly and registers only after worker subscription", async () => {
    expect(await enableClosedAppPush("viewer", publicKey)).toBe("registered");
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: bytes.buffer });
    expect(fetchMock).toHaveBeenCalledWith("/api/push-subscription", expect.objectContaining({
      method: "POST", credentials: "same-origin",
      headers: { "x-ptahx-viewer": "viewer", "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: "fixture" }),
    }));
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("does not enroll if device permission is denied", async () => {
    requestPermission.mockResolvedValue("denied");
    expect(await enableClosedAppPush("viewer", publicKey)).toBe("permission-denied");
    expect(subscribe).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cleans up only newly created subscriptions after failed registration", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    expect(await enableClosedAppPush("viewer", publicKey)).toBe("unavailable");
    expect(unsubscribe).toHaveBeenCalledOnce();
    unsubscribe.mockClear();
    getSubscription.mockResolvedValue(existing);
    fetchMock.mockResolvedValue(new Response(null, { status: 409 }));
    expect(await enableClosedAppPush("viewer", publicKey)).toBe("conflict");
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("refuses to replace an existing registration with a different key", async () => {
    getSubscription.mockResolvedValue({ ...existing, options: { applicationServerKey: new Uint8Array(65).buffer } });
    expect(await enableClosedAppPush("viewer", publicKey)).toBe("key-changed");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("requires server confirmation before reporting revocation and leaves shared browser endpoint intact", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    expect(await disableClosedAppPush("viewer")).toBe(false);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ revoked: true })));
    expect(await disableClosedAppPush("viewer")).toBe(true);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/push-subscription", expect.objectContaining({ method: "DELETE" }));
    expect(unsubscribe).not.toHaveBeenCalled();
  });
});
