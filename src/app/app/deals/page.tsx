/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { WorkNavigation, agreementNextStep } from "@/components/workspace/work-navigation";
import { FormNotice } from "@/components/ui/form-notice";

import { AppSection } from "@/components/app-section";
import { CursorPagination } from "@/components/cursor-pagination";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/session";
import { getUserDealsPage } from "@/lib/data/app";
import { formatMoney } from "@/lib/money";

export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const params = await searchParams;
  const page = await getUserDealsPage(user.id, { cursor: params.cursor, pageSize: 20 }).catch((error: unknown) => {
    unstable_rethrow(error);
    console.error("[ptahx:agreements] unavailable");
    return null;
  });
  const deals = page?.items ?? [];

  return (
    <AppSection
      description="Follow your agreed work, deliveries and approvals. No real funds are collected or held during beta."
      title="Agreements"
    >
      <WorkNavigation current="deals" />
      {!page ? <FormNotice tone="warning">Agreements are temporarily unavailable. Your records have not changed.</FormNotice> : deals.length ? (
        <div className="grid gap-5 xl:grid-cols-2">
          {deals.map((deal: any) => {
            const role = deal.participants.find((participant: { userId: string }) => participant.userId === user.id)?.role;
            const next = agreementNextStep(deal.status, role);
            return (
            <Card className="flex flex-col justify-between gap-5" key={deal.id}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>
                    {deal.status.toLowerCase().replaceAll("_", " ")}
                  </Badge>
                  <Badge>Agreed value: {formatMoney(deal.valueMinor, deal.currency)}</Badge>
                </div>
                <Link
                  className="mt-4 block text-lg font-black text-[color:var(--px-text)] hover:text-[color:var(--px-primary)]"
                  href={`/app/deals/${deal.id}`}
                >
                  {getDealTitle(deal)}
                </Link>
                <p className="mt-2 text-sm leading-6 text-[color:var(--px-text-muted)]">
                  {next.detail}
                </p>
              </div>
              <div className="grid gap-2">
                <ButtonLink href={`/app/deals/${deal.id}${next.route}`}>{next.label}</ButtonLink>
                <div className="grid grid-cols-2 gap-2">
                  <ButtonLink href={`/app/deals/${deal.id}`} size="sm" variant="secondary">Details</ButtonLink>
                  <ButtonLink href={`/app/deals/${deal.id}/escrow`} size="sm" variant="secondary">History</ButtonLink>
                </div>
              </div>
            </Card>
          );})}
        </div>
      ) : (
        <EmptyState
          action={<div className="flex flex-wrap justify-center gap-2"><ButtonLink href="/app/proposals/received">Review proposals</ButtonLink><ButtonLink href="/app/discover" variant="secondary">Explore opportunities</ButtonLink></div>}
          body="Accepted proposals become agreement workspaces here."
          title="No agreements yet"
        />
      )}
      {page && <CursorPagination
        basePath="/app/deals"
        cursor={page.cursor}
        label="Agreements pagination"
        nextCursor={page.nextCursor}
      />}
    </AppSection>
  );
}

function getDealTitle(deal: any) {
  if ("title" in deal && typeof deal.title === "string") {
    return deal.title;
  }

  return deal.proposal.opportunity.title;
}
