import { ButtonLink } from "@/components/ui/button";
import { AdminSection } from "@/components/admin-section";
import { Card, EmptyState } from "@/components/ui/card";
import { getPrisma } from "@/lib/db/prisma";
import { requireCapabilityOrNotFound } from "@/lib/auth/session";

export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireCapabilityOrNotFound("support:manage");
  const { status } = await searchParams;
  const validStatuses = ["OPEN", "IN_PROGRESS", "WAITING_ON_USER", "RESOLVED", "CLOSED"] as const;
  const selected = validStatuses.find(value => value === status);
  const tickets = await getPrisma().supportTicket.findMany({
    where: selected ? { status: selected } : { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_ON_USER"] } },
    select: {
      _count: { select: { messages: true } },
      author: { select: { name: true, username: true } },
      category: true,
      id: true,
      status: true,
      subject: true,
      updatedAt: true,
    },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });

  return (
    <AdminSection
      description="Respond to members, manage requests and review resolved cases."
      title="Support"
    >
      <nav aria-label="Support status filters" className="mb-4 flex flex-wrap gap-2">
        <ButtonLink href="/admin/support" size="sm" variant={!selected ? "primary" : "secondary"}>Active</ButtonLink>
        {validStatuses.map(value => <ButtonLink key={value} href={`/admin/support?status=${value}`} size="sm" variant={selected === value ? "primary" : "secondary"}>{value.toLowerCase().replaceAll("_", " ")}</ButtonLink>)}
      </nav>
      {tickets.length ? (
        <div className="grid gap-3">
          {tickets.map((ticket) => (
            <Card key={ticket.id}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-[color:var(--px-primary)]">
                    {ticket.category} · {ticket.status}
                  </p>
                  <h2 className="mt-1 font-bold text-[color:var(--px-text)]">{ticket.subject}</h2>
                  <p className="mt-2 text-sm text-[color:var(--px-text-muted)]">
                    Opened by {ticket.author.username || ticket.author.name} · {ticket._count.messages} message(s)
                  </p>
                </div>
                <div className="grid gap-2"><p className="text-xs text-[color:var(--px-text-muted)]">Updated {ticket.updatedAt.toLocaleString()}</p><ButtonLink href={`/admin/support/${ticket.id}`} size="sm" variant="secondary">Open request</ButtonLink></div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState body="No requests match this filter." title="No support tickets" />
      )}
    </AdminSection>
  );
}
