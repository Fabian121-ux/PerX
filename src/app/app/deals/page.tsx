/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { ArrowRight, Clock3, ClipboardCheck, PackageCheck } from "lucide-react";
import { CommerceNavigation } from "@/components/deals/commerce-navigation";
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
  const page = await getUserDealsPage(user.id, { cursor: params.cursor, pageSize: 20 }).catch((error) => {
    unstable_rethrow(error);
    console.error("[ptahx:deals] agreement list unavailable");
    return null;
  });
  const deals = page?.items ?? [];

  return (
    <AppSection
      description="Manage accepted proposals, milestones and submitted work. Online payments are not active."
      title="Agreements"
    >
      <CommerceNavigation active="/app/deals" />
      {page === null ? <FormNotice tone="warning">Agreements are temporarily unavailable. Your records have not changed. Try refreshing this page.</FormNotice> : deals.length ? (
        <div className="grid gap-5 xl:grid-cols-2">
          {deals.map((deal: any) => (
            <Card className="flex min-w-0 flex-col justify-between gap-4" key={deal.id}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>
                    {getAgreementLabel(deal.status)}
                  </Badge>
                  <span className="text-xs font-semibold text-[color:var(--px-text-muted)]">Agreed value: {formatMoney(deal.valueMinor, deal.currency)}</span>
                </div>
                <Link
                  className="mt-3 block break-words text-lg font-black text-[color:var(--px-text)] hover:text-[color:var(--px-primary)]"
                  href={`/app/deals/${deal.id}`}
                >
                  {getDealTitle(deal)}
                </Link>
                <p className="mt-2 text-sm leading-6 text-[color:var(--px-text-muted)]">
                  {getAgreementHint(deal.status)}
                </p>
              </div>
              <div className="grid gap-2">
                <ButtonLink href={`/app/deals/${deal.id}`} className="w-full justify-between">Open agreement <ArrowRight aria-hidden size={17} /></ButtonLink>
                <div className="grid grid-cols-3 gap-1">
                <ButtonLink
                  href={`/app/deals/${deal.id}/milestones`}
                  size="sm"
                  variant="secondary"
                >
                  <ClipboardCheck aria-hidden className="mr-1 hidden sm:block" size={14} /> Milestones
                </ButtonLink>
                <ButtonLink
                  href={`/app/deals/${deal.id}/deliveries`}
                  size="sm"
                  variant="secondary"
                >
                  <PackageCheck aria-hidden className="mr-1 hidden sm:block" size={14} /> Deliveries
                </ButtonLink>
                <ButtonLink
                  href={`/app/deals/${deal.id}/escrow`}
                  size="sm"
                  variant="secondary"
                >
                  <Clock3 aria-hidden className="mr-1 hidden sm:block" size={14} /> History
                </ButtonLink>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState
          action={<ButtonLink href="/app/discover">Open discovery</ButtonLink>}
          body="Accepted proposals become agreement workspaces here."
          title="No agreements yet"
        />
      )}
      <CursorPagination
        basePath="/app/deals"
        cursor={page?.cursor}
        label="Agreements pagination"
        nextCursor={page?.nextCursor}
      />
    </AppSection>
  );
}

function getDealTitle(deal: any) {
  if ("title" in deal && typeof deal.title === "string") {
    return deal.title;
  }

  return deal.proposal.opportunity.title;
}

function getAgreementLabel(status: string) {
  const labels: Record<string, string> = { IN_PROGRESS: "In progress", SUBMITTED: "Work submitted", UNDER_REVIEW: "Under review", APPROVED: "Work approved", RELEASED: "Simulated release", FUNDED: "Simulated funding", DISPUTED: "Disputed" };
  return labels[status] ?? status.toLowerCase().replaceAll("_", " ");
}

function getAgreementHint(status: string) {
  const hints: Record<string, string> = {
    IN_PROGRESS: "Track milestones and prepare the next delivery.",
    SUBMITTED: "Review the submitted work and its acceptance terms.",
    UNDER_REVIEW: "Check the latest review status.",
    APPROVED: "Work approved. Open the agreement to view feedback.",
    RELEASED: "Simulated completion only; no payment was released.",
    DISPUTED: "Review the agreement history and contact support if needed.",
  };
  return hints[status] ?? "Open the agreement for its current status and terms.";
}
