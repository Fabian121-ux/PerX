import { redirect } from "next/navigation";
import { AppSection } from "@/components/app-section";
import { CursorPagination } from "@/components/cursor-pagination";
import { getCurrentUser } from "@/lib/auth/session";
import { getAgreementRecords } from "@/lib/data/agreement-records";
import { Card, EmptyState } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { FormNotice } from "@/components/ui/form-notice";
import { formatMoney } from "@/lib/money";

export default async function WalletPage({ searchParams }: { searchParams?: Promise<{ cursor?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const page = await getAgreementRecords(user.id, "completed", (await searchParams)?.cursor);
  return (
    <AppSection title="Wallet" description="Your completed agreement history. Financial services are not active in this beta.">
      <Card className="grid gap-3">
        <h2 className="font-bold text-[color:var(--px-text)]">Wallet unavailable</h2>
        <p className="text-2xl font-black text-[color:var(--px-text)]">Not active</p>
        <p className="text-sm leading-6 text-[color:var(--px-text-muted)]">No wallet balance, deposits, withdrawals or payouts are available. Agreement values below are not earnings, payments or funds held by PtahX.</p>
        <div className="flex flex-wrap gap-2"><ButtonLink href="/app/escrow" variant="secondary">Agreement states</ButtonLink><ButtonLink href="/app/deals" variant="secondary">My agreements</ButtonLink></div>
      </Card>
      <section aria-label="Completed agreement history" className="grid gap-3">
        <h2 className="text-lg font-bold text-[color:var(--px-text)]">Completed agreement history</h2>
        {page.unavailable ? <FormNotice tone="warning">Records are temporarily unavailable. No balance or payment status has been inferred.</FormNotice> : page.items.length ? page.items.map((deal) => (
          <Card key={deal.id} className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1"><h3 className="break-words font-bold text-[color:var(--px-text)]">{deal.proposal.opportunity.title}</h3><p className="mt-1 text-xs text-[color:var(--px-text-muted)]">Updated {deal.updatedAt.toLocaleDateString("en-NG")} · Work approved</p><p className="mt-2 text-sm font-bold text-[color:var(--px-text)]">Agreed value: {formatMoney(deal.valueMinor, deal.currency)} (not a payment)</p></div>
            <ButtonLink href={`/app/deals/${deal.id}`} variant="secondary">View agreement</ButtonLink>
          </Card>
        )) : <EmptyState title="No completed agreements" body={page.preview ? "Live records are unavailable in preview." : "Approved and released agreement records will appear here."} />}
      </section>
      <CursorPagination basePath="/app/wallet" cursor={page.cursor} nextCursor={page.nextCursor} label="Agreement history pages" />
    </AppSection>
  );
}
