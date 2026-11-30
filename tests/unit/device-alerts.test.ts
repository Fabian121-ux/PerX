// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deviceAlertsEnabled, setDeviceAlertsEnabled, showDeviceActivity } from "@/lib/notifications/device-alerts";
import { hasUnreadActivity } from "@/components/pwa/activity-badge";

describe("private device alerts", () => {
  const showNotification = vi.fn();
  const close = vi.fn();
  const getRegistration = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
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
      body: "Device notifications are enabled.", silent: true, data: { type: "ptahx-activity" },
    }));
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
