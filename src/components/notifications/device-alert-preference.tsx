"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { deviceAlertsSupported, setDeviceAlertsEnabled, showDeviceActivity, useDeviceAlertsEnabled, useDeviceAlertsSupported } from "@/lib/notifications/device-alerts";

export function DeviceAlertPreference() {
  const supported = useDeviceAlertsSupported();
  const enabled = useDeviceAlertsEnabled();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  async function enable() {
    if (!deviceAlertsSupported()) return;
    setPending(true);
    setFeedback("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setDeviceAlertsEnabled(false);
        setFeedback("Permission was not granted. You can change it in your browser or device settings.");
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration("/");
      if (!registration?.active) {
        setFeedback("The app service worker is not active yet. Reload or install the app and try again.");
        return;
      }
      setDeviceAlertsEnabled(true);
      setFeedback("Device alerts enabled on this browser.");
    } catch { setFeedback("Device alerts could not be enabled. Try again."); }
    finally { setPending(false); }
  }
  async function test() {
    setPending(true);
    try {
      const shown = await showDeviceActivity(true);
      setFeedback(shown ? "Test notification sent to your device." : "Could not show a test notification. Check your app update and permissions.");
    } catch { setFeedback("The device did not accept the test notification."); }
    finally { setPending(false); }
  }
  return <section className="mt-3 grid gap-2 rounded-xl border border-[color:var(--px-border)] p-3" aria-label="Device alerts">
    <h3 className="text-sm font-bold text-[color:var(--px-text)]">Device notifications</h3>
    <p className="text-sm text-[color:var(--px-text-muted)]">Receive private, silent activity alerts in the notification tray while PtahX is running in the background. Delivery may pause when your browser suspends the app. Closed-app push is not available yet.</p>
    {!supported ? <p className="text-xs text-[color:var(--px-text-muted)]">Not supported in this browser. On iPhone or iPad, install PtahX to your Home Screen and open it there.</p> : <div className="flex flex-wrap gap-2">
      {enabled ? <><Button type="button" variant="secondary" disabled={pending} onClick={test}>Test notification</Button><Button type="button" variant="secondary" disabled={pending} onClick={() => { setDeviceAlertsEnabled(false); setFeedback("Device alerts disabled."); }}>Disable</Button></> : <Button type="button" disabled={pending} onClick={enable}>{pending ? "Checking permission…" : "Enable device alerts"}</Button>}
    </div>}
    {feedback && <p role="status" className="text-sm text-[color:var(--px-text-muted)]">{feedback}</p>}
  </section>;
}
