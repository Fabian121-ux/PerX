// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deviceAlertsEnabled, setAudibleDeviceAlertsEnabled, setDeviceAlertsEnabled, showDeviceActivity } from "@/lib/notifications/device-alerts";
import { activitySeenKey, loadSeenNotifications, saveSeenNotifications } from "@/lib/notifications/activity-banners";
import { hasUnreadActivity } from "@/components/pwa/activity-badge";

describe("private device alerts", () => {
  const showNotification = vi.fn();
  const close = vi.fn();
  const getRegistration = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("Notification", { permission: "granted" });
    vi.stubGlobal("navigator", {
      serviceWorker: { getRegistration },
    });
    getRegistration.mockResolvedValue({ active: {}, showNotification, getNotifications: vi.fn().mockResolvedValue([{ close }]) });
  });
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
  it("requires explicit opt-in, even when browser permission is granted", async () => {
    expect(deviceAlertsEnabled()).toBe(false);
    expect(await showDeviceActivity(true)).toBe(false);
    expect(showNotification).not.toHaveBeenCalled();
    setDeviceAlertsEnabled(true);
    expect(await showDeviceActivity(true)).toBe(true);
    expect(showNotification).toHaveBeenCalledWith("PtahX", expect.objectContaining({
      body: "Device notifications are enabled.", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", silent: true, data: { type: "ptahx-activity" },
    }));
  });
  it("uses normal alert behavior only when explicitly enabled", async () => {
    setDeviceAlertsEnabled(true);
    setAudibleDeviceAlertsEnabled(true);
    await expect(showDeviceActivity(true)).resolves.toBe(true);
    expect(showNotification).toHaveBeenCalledWith("PtahX", expect.objectContaining({ silent: false }));
    setAudibleDeviceAlertsEnabled(false);
    await showDeviceActivity(true);
    expect(showNotification).toHaveBeenLastCalledWith("PtahX", expect.objectContaining({ silent: true }));
  });
  it("stores notification IDs only, per account and tab", () => {
    saveSeenNotifications("viewer-a", new Set(["notification:1", "notification:2"]));
    expect(sessionStorage.getItem(activitySeenKey("viewer-a"))).toBe('["notification:1","notification:2"]');
    expect(loadSeenNotifications("viewer-a")).toEqual(new Set(["notification:1", "notification:2"]));
    expect(loadSeenNotifications("viewer-b")).toBeNull();
    sessionStorage.setItem(activitySeenKey("viewer-a"), "invalid");
    expect(loadSeenNotifications("viewer-a")).toBeNull();
  });
  it("stops delivery after browser permission is revoked", async () => {
    setDeviceAlertsEnabled(true);
    vi.stubGlobal("Notification", { permission: "denied" });
    expect(await showDeviceActivity(true)).toBe(false);
    expect(showNotification).not.toHaveBeenCalled();
  });
  it("does not claim success without an active service worker", async () => {
    setDeviceAlertsEnabled(true);
    getRegistration.mockResolvedValue({ active: null });
    expect(await showDeviceActivity(true)).toBe(false);
  });
  it("uses a dot for unread activity rather than summing overlapping buckets", () => {
    expect(hasUnreadActivity({ generalActivity: 0, unreadNews: 0, pendingConnectionRequests: 0, unreadConversations: 0 })).toBe(false);
    expect(hasUnreadActivity({ generalActivity: 2, unreadNews: 2, pendingConnectionRequests: 0, unreadConversations: 0 })).toBe(true);
  });
});
