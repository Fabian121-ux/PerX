import { notFound } from "next/navigation";
import { AdminSection } from "@/components/admin-section";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SupportReplyForm, SupportStatusForm } from "@/components/support/support-response-form";
import { getSupportTicketDetail } from "@/features/support/data";
import { requireCapabilityOrNotFound } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export default async function AdminSupportTicketPage({ params }: { params: Promise<{ ticketId: string }> }) {
  const user = await requireCapabilityOrNotFound("support:manage");
  const { ticketId } = await params;
  const ticket = await getSupportTicketDetail({ ticketId, roles: user.roles, userId: user.id });
  if (!ticket) notFound();
  return (
    <AdminSection title={ticket.subject} description={`${ticket.category} · ${ticket.status.replaceAll("_", " ")}`}>
      <ButtonLink href="/admin/support" variant="secondary">Back to support queue</ButtonLink>
      <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Card className="min-w-0">
          <h2 className="font-bold">Request conversation</h2>
          <div className="my-4 grid gap-3">
            {ticket.messages.map(message => (
              <article key={message.id} className="min-w-0 border-b border-[color:var(--px-border)] pb-3">
                <div className="flex flex-wrap justify-between gap-1 text-xs font-semibold">
                  <span>{message.sender.id === ticket.authorId ? message.sender.name : "PtahX support"}</span>
                  <time dateTime={message.createdAt.toISOString()}>{message.createdAt.toLocaleString()}</time>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 [overflow-wrap:anywhere]">{message.body}</p>
              </article>
            ))}
          </div>
          {ticket.status === "RESOLVED" || ticket.status === "CLOSED" ? <p className="text-sm text-[color:var(--px-text-muted)]">Reopen the request before sending another reply.</p> : <SupportReplyForm ticketId={ticket.id} />}
        </Card>
        <Card className="min-w-0">
          <SupportStatusForm key={ticket.status} ticketId={ticket.id} currentStatus={ticket.status} />
        </Card>
      </div>
    </AdminSection>
  );
}
