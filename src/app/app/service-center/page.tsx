import { AppSection } from "@/components/app-section";
import { getCurrentUser } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";
import { Card, EmptyState } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { RouteFeedback } from "@/components/ui/route-feedback";

export default async function ServiceCenterPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  const params = await searchParams;

  const tickets = await getPrisma().supportTicket.findMany({
    where: { authorId: user.id },
    orderBy: { updatedAt: "desc" },
    take: 50,
    include: {
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1
      }
    }
  });

  const created =
    params.created && tickets.some((ticket) => ticket.id === params.created);

  return (
    <AppSection
      title="Service Center"
      description="Get help with your account, opportunities, agreements and technical issues."
      actions={<ButtonLink href="/app/service-center/new">Create Ticket</ButtonLink>}
    >
      <RouteFeedback
        feedback={
          created
            ? {
                description: "Your request is in the support queue.",
                title: "Support request sent",
                tone: "success",
              }
            : null
        }
      />
      <div className="mb-5 grid gap-2">
        <h2 className="text-base font-bold text-[color:var(--px-text)]">Quick help</h2>
        <details className="border-b border-[color:var(--px-border)] py-2"><summary className="cursor-pointer py-2 text-sm font-semibold">How do I get publishing access?</summary><p className="my-2 text-sm text-[color:var(--px-text-muted)]">Eligible trader applications are approved automatically after email verification and eligibility checks.</p><ButtonLink href="/app/trader" size="sm" variant="secondary">Trading access</ButtonLink></details>
        <details className="border-b border-[color:var(--px-border)] py-2"><summary className="cursor-pointer py-2 text-sm font-semibold">How do agreements work?</summary><p className="my-2 text-sm text-[color:var(--px-text-muted)]">Eligible members can create proposals. Both parties must agree to the same terms. PtahX does not currently hold or transfer funds.</p><ButtonLink href="/app/deals" size="sm" variant="secondary">View agreements</ButtonLink></details>
        <details className="border-b border-[color:var(--px-border)] py-2"><summary className="cursor-pointer py-2 text-sm font-semibold">How can I report inappropriate content?</summary><p className="my-2 text-sm text-[color:var(--px-text-muted)]">Use the three-dot menu on a post or comment to report content. You can also block the author.</p></details>
      </div>
      <h2 className="mb-3 font-bold text-[color:var(--px-text)]">Your requests</h2>
      {tickets.length > 0 ? (
        <div className="grid gap-4">
          {tickets.map(ticket => (
            <Card key={ticket.id} className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-3">
                  <h3 className="font-semibold text-[color:var(--px-text)]">{ticket.subject}</h3>
                  <Badge className={
                    ticket.status === "OPEN" ? "bg-blue-100 text-blue-800" :
                    ticket.status === "RESOLVED" ? "bg-emerald-100 text-emerald-800" :
                    ticket.status === "CLOSED" ? "bg-slate-100 text-slate-800" :
                    "bg-[color:var(--px-warning)] text-white"
                  }>
                    {ticket.status}
                  </Badge>
                </div>
                <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-[color:var(--px-primary)]">{ticket.category}</p>
                {ticket.messages.length > 0 && (
                  <p className="mt-2 text-sm text-[color:var(--px-text-muted)] line-clamp-2">
                    {ticket.messages[0].body}
                  </p>
                )}
                <p className="mt-2 text-xs text-[color:var(--px-text-muted)]">
                  Last updated {new Date(ticket.updatedAt).toLocaleDateString()}
                </p>
                <ButtonLink
                  className="mt-3"
                  href={`/app/service-center/${ticket.id}`}
                  size="sm"
                  variant="secondary"
                >
                  View request
                </ButtonLink>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No support tickets"
          body="You have no open or past support tickets. If you need help, open a new ticket."
          action={<ButtonLink href="/app/service-center/new">Create Ticket</ButtonLink>}
        />
      )}
    </AppSection>
  );
}
