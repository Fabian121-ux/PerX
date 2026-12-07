"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { deviceAlertsSupported, setAudibleDeviceAlertsEnabled, setDeviceAlertsEnabled, showDeviceActivity, useAudibleDeviceAlertsEnabled, useDeviceAlertsEnabled, useDeviceAlertsSupported } from "@/lib/notifications/device-alerts";

export function DeviceAlertPreference() {
  const supported = useDeviceAlertsSupported();
  const enabled = useDeviceAlertsEnabled();
  const audible = useAudibleDeviceAlertsEnabled();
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
      setFeedback("Device alerts enabled. Use Test notification to check this device.");
    } catch { setFeedback("Device alerts could not be enabled. Try again."); }
    finally { setPending(false); }
  }
  async function test() {
    setPending(true);
    try {
      const shown = await showDeviceActivity(true);
      setFeedback(shown ? "Test notification accepted by the browser. Check your notification tray." : "Could not show a test notification. Check your app update and permissions.");
    } catch { setFeedback("The device did not accept the test notification."); }
    finally { setPending(false); }
  }
  return <section className="mt-3 grid gap-2 rounded-xl border border-[color:var(--px-border)] p-3" aria-label="Device alerts">
    <h3 className="text-sm font-bold text-[color:var(--px-text)]">Device notifications</h3>
    <p className="text-sm text-[color:var(--px-text-muted)]">Receive private activity alerts while PtahX is running in the background. Your device controls lock-screen visibility, sound and pop-up banners. Delivery may pause when the browser suspends the app. Closed-app push is not available yet.</p>
    {!supported ? <p className="text-xs text-[color:var(--px-text-muted)]">Not supported in this browser. On iPhone or iPad, install PtahX to your Home Screen and open it there.</p> : <div className="flex flex-wrap gap-2">
      {enabled ? <><Button type="button" variant="secondary" disabled={pending} onClick={test}>Test notification</Button><Button type="button" variant="secondary" disabled={pending} onClick={() => { setDeviceAlertsEnabled(false); setFeedback("Device alerts disabled."); }}>Disable</Button></> : <Button type="button" disabled={pending} onClick={enable}>{pending ? "Checking permission…" : "Enable device alerts"}</Button>}
    </div>}
    {enabled ? <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[color:var(--px-border)] p-3">
      <input type="checkbox" className="mt-1 size-5 shrink-0 accent-[color:var(--px-primary)]" checked={audible} onChange={(event) => setAudibleDeviceAlertsEnabled(event.target.checked)} />
      <span><span className="block text-sm font-bold text-[color:var(--px-text)]">Allow sound and pop-up alerts</span><span className="block text-xs text-[color:var(--px-text-muted)]">Off by default. Your browser and device settings determine whether a banner or sound appears.</span></span>
    </label> : null}
    {feedback && <p role="status" className="text-sm text-[color:var(--px-text-muted)]">{feedback}</p>}
  </section>;
}
