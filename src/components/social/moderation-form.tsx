"use client";
import { useActionState, useState } from "react";
import { moderateSocialAction } from "@/features/social/actions";
import { Button } from "@/components/ui/button";

export function SocialModerationForm({ targetId, targetType, moderationStatus = "APPROVED" }: {
  targetId: string;
  targetType: "post" | "comment";
  moderationStatus?: string;
}) {
  const [decision, setDecision] = useState<"hide" | "restore" | "remove">(moderationStatus === "REJECTED" ? "restore" : "hide");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [state, submit, pending] = useActionState(moderateSocialAction, { status: "idle" });
  const actionLabel = decision === "hide" ? "Hide" : decision === "restore" ? "Restore" : "Remove";
  return (
    <form action={submit} className="grid gap-2">
      <input name="targetId" type="hidden" value={targetId} />
      <input name="targetType" type="hidden" value={targetType} />
      <label className="grid gap-1 text-sm font-semibold">
        Action
        <select name="decision" value={decision} disabled={pending} onChange={(event) => { setDecision(event.target.value as typeof decision); setConfirmRemove(false); }} className="min-h-11 rounded-lg border border-white/20 bg-[#191919] px-3 text-white">
          {moderationStatus === "REJECTED" ? <option value="restore">Restore visibility</option> : <option value="hide">Hide from everyone</option>}
          <option value="remove">Remove from community</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm font-semibold">
        Moderation reason
        <input className="min-h-11 min-w-0 rounded-lg border border-white/20 bg-[#191919] px-3 py-2 text-white outline-none focus-visible:ring-2 focus-visible:ring-amber-300" name="reason" minLength={8} maxLength={1000} required disabled={pending} placeholder="Explain this decision" />
      </label>
      {decision === "remove" ? <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" name="confirmRemove" value="yes" checked={confirmRemove} onChange={event => setConfirmRemove(event.target.checked)} required disabled={pending} /> I confirm removal. The content will be retained privately for audit and cannot be restored through this control.</label> : null}
      <Button type="submit" disabled={pending || (decision === "remove" && !confirmRemove)} variant={decision === "remove" ? "destructive" : "primary"}>
        {pending ? "Saving…" : `${actionLabel} ${targetType}`}
      </Button>
      {state.message && <p role={state.status === "error" ? "alert" : "status"}>{state.message}</p>}
    </form>
  );
}
