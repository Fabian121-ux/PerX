"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { disableClosedAppPush, enableClosedAppPush } from "@/lib/notifications/push-enrollment-client";

const feedbackByStatus = {
  registered: "Device registered for closed-app notifications. Delivery depends on your browser and device settings.",
  unsupported: "Closed-app notifications are not supported in this browser.",
  "permission-denied": "Notification permission was not granted.",
  "worker-unavailable": "The app worker is not active. Reload and try again.",
  "key-changed": "The browser has an older push registration. Review its notification settings before retrying.",
  conflict: "This browser registration is unavailable for this session. Sign out of the previous session before trying again.",
  unavailable: "Registration could not be completed. Try again.",
};

export function ClosedAppPushPreference({ userId, publicKey }: { userId: string; publicKey: string | null }) {
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  async function change(enable: boolean) {
    setPending(true);
    setFeedback("");
    try {
      if (enable) {
        if (!publicKey) return;
        const status = await enableClosedAppPush(userId, publicKey);
        setFeedback(feedbackByStatus[status]);
      } else {
        setFeedback(await disableClosedAppPush(userId) ? "Closed-app delivery revoked for this session." : "Could not revoke delivery. Try again.");
      }
    } catch { setFeedback("Could not update closed-app notifications. Try again."); }
    finally { setPending(false); }
  }
  return <section aria-label="Closed-app notifications" className="mt-3 grid gap-2 rounded-xl border border-[color:var(--px-border)] p-3">
    <h3 className="text-sm font-bold">Closed-app notifications</h3>
    <p className="text-sm text-[color:var(--px-text-muted)]">Opt in for this signed-in session. Alerts contain no private message content and are silent by default. Your device controls lock-screen visibility.</p>
    {!publicKey && <p className="text-sm text-[color:var(--px-text-muted)]">New registrations and sending are paused. You can still revoke this session.</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={pending || !publicKey} onClick={() => void change(true)}>Enable closed-app alerts</Button>
      <Button type="button" variant="secondary" disabled={pending} onClick={() => void change(false)}>Disable closed-app alerts</Button>
    </div>
    {feedback && <p role="status" className="text-sm text-[color:var(--px-text-muted)]">{feedback}</p>}
  </section>;
}
