"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { replySupportTicketAction, updateSupportTicketStatusAction, type SupportTicketFormState } from "@/features/support/actions";

const initial: SupportTicketFormState = { status: "idle" };
export function SupportReplyForm({ ticketId }: { ticketId: string }) {
  const [message, setMessage] = useState("");
  const [state, submit, pending] = useActionState(async (previous: SupportTicketFormState, data: FormData) => {
    const result = await replySupportTicketAction(previous, data);
    if (result.status === "success") setMessage("");
    return result;
  }, initial);
  return (
    <form action={submit} aria-busy={pending} className="grid gap-2">
      <input type="hidden" name="ticketId" value={ticketId} />
      <label className="grid gap-1.5 text-sm font-semibold">Reply to request
        <textarea name="message" value={message} onChange={e => setMessage(e.target.value)} disabled={pending} maxLength={4000} required rows={3} placeholder="Write your reply…" className="w-full min-w-0 resize-y rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-3 text-base font-normal text-[color:var(--px-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]" />
      </label>
      <div className="flex justify-end"><Button type="submit" disabled={pending || !message.trim()}>{pending ? "Sending…" : "Send reply"}</Button></div>
      {state.message ? <p className="text-sm" role={state.status === "error" ? "alert" : "status"}>{state.message}</p> : null}
    </form>
  );
}
export function SupportStatusForm({ ticketId, currentStatus }: { ticketId: string; currentStatus: string }) {
  const [state, submit, pending] = useActionState(updateSupportTicketStatusAction, initial);
  return (
    <form action={submit} className="grid gap-2">
      <input name="ticketId" type="hidden" value={ticketId} />
      <label className="grid gap-1 text-sm font-semibold">Request status
        <select name="status" defaultValue={currentStatus} className="min-h-11 rounded-lg border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-3 text-[color:var(--px-text)]">
          {["OPEN", "IN_PROGRESS", "WAITING_ON_USER", "RESOLVED", "CLOSED"].map(status => <option key={status} value={status}>{status.toLowerCase().replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Update status"}</Button>
      {state.message ? <p role={state.status === "error" ? "alert" : "status"} className="text-sm">{state.message}</p> : null}
    </form>
  );
}
