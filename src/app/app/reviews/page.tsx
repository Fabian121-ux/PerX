import { unstable_rethrow } from "next/navigation";
import { WorkNavigation } from "@/components/workspace/work-navigation";
import { AppSection } from "@/components/app-section";
import { Card, EmptyState } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { FormNotice } from "@/components/ui/form-notice";
import { requireUser } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db/prisma";
import { getResolvedDataMode } from "@/lib/env";
import { hasCapability } from "@/lib/permissions/capabilities";

const pageSize = 20;

export default async function ReviewsPage({ searchParams }: {
  searchParams?: Promise<{ page?: string; error?: string }>;
}) {
  const user = await requireUser();
  const params = (await searchParams) ?? {};
  const page = Math.max(1, Math.min(1000, /^\d+$/.test(params.page ?? "") ? Number(params.page) : 1));
  const canReview = hasCapability(user.roles, "review:create:eligible");

  if (getResolvedDataMode() === "mock") return (
    <AppSection title="Reviews" description="Feedback on completed agreements.">
      <EmptyState title="Preview only" body="Real review records are available when you sign in to the live platform." />
    </AppSection>
  );

  const db = getPrisma();
  const [dealsResult, reviewsResult] = await Promise.allSettled([
    db.deal.findMany({
      where: { status: { in: ["APPROVED", "RELEASED"] }, participants: { some: { userId: user.id } } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
      select: {
        id: true,
        proposal: { select: { opportunity: { select: { title: true } } } },
        participants: { select: { userId: true, user: { select: { name: true } } } },
        reviews: { where: { authorId: user.id }, select: { subjectId: true } },
      },
    }),
    db.review.findMany({
      where: { OR: [{ authorId: user.id }, { subjectId: user.id, visibility: "PUBLIC" }] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 20,
      select: { id: true, authorId: true, dealId: true, title: true, body: true, rating: true, visibility: true, createdAt: true, author: { select: { name: true } }, subject: { select: { name: true } } },
    }),
  ]);

  for (const result of [dealsResult, reviewsResult]) {
    if (result.status === "rejected") {
      unstable_rethrow(result.reason);
      console.error("[ptahx:reviews] workspace query unavailable");
    }
  }

  const deals = dealsResult.status === "fulfilled" ? dealsResult.value : null;
  const reviews = reviewsResult.status === "fulfilled" ? reviewsResult.value : null;

  return (
    <AppSection title="Reviews" description="Give feedback after an eligible completed agreement and track your reputation."
      actions={<ButtonLink href="/app/trust" variant="secondary">View reputation</ButtonLink>}>
      <WorkNavigation current="reviews" />
      {params.error ? <FormNotice tone="warning">That review could not be recorded. Check the agreement and your eligibility.</FormNotice> : null}
      <section aria-label="Completed agreements" className="grid gap-3">
        <h2 className="text-lg font-bold text-[color:var(--px-text)]">Completed agreements</h2>
        {deals === null ? <FormNotice tone="warning">Agreements are temporarily unavailable. Your records have not changed.</FormNotice> : deals.length === 0 ? <EmptyState title="No completed agreements on this page" body="Review opportunities appear once work has been approved or released." /> : deals.slice(0, pageSize).map((deal) => {
          const reviewed = new Set(deal.reviews.map((review) => review.subjectId));
          const remaining = deal.participants.filter((participant) => participant.userId !== user.id && !reviewed.has(participant.userId));
          return <Card key={deal.id} className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1"><h3 className="break-words font-bold text-[color:var(--px-text)]">{deal.proposal.opportunity.title}</h3>
              <p className="mt-1 text-sm text-[color:var(--px-text-muted)]">{!canReview ? "Review permission unavailable" : remaining.length ? "Feedback available" : "Feedback already recorded"}</p></div>
            <ButtonLink href={`/app/deals/${deal.id}`} variant="secondary">{canReview && remaining.length ? "Leave feedback" : "View agreement"}</ButtonLink>
          </Card>;
        })}
        <nav aria-label="Agreement pages" className="flex items-center justify-between gap-2">
          {page > 1 ? <ButtonLink href={`/app/reviews?page=${page - 1}`} variant="secondary">Previous</ButtonLink> : <span />}
          {deals && deals.length > pageSize && page < 1000 ? <ButtonLink href={`/app/reviews?page=${page + 1}`} variant="secondary">Next</ButtonLink> : null}
        </nav>
      </section>
      <section aria-label="Recent feedback" className="grid gap-3">
        <h2 className="text-lg font-bold text-[color:var(--px-text)]">Recent feedback</h2>
        <p className="text-sm text-[color:var(--px-text-muted)]">Up to 20 latest reviews you wrote or public reviews you received.</p>
        {reviews === null ? <FormNotice tone="warning">Feedback is temporarily unavailable.</FormNotice> : reviews.length === 0 ? <EmptyState title="No feedback yet" body="Feedback will appear here when a review is recorded." /> : reviews.map((review) => <Card key={review.id}>
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold text-[color:var(--px-text-muted)]">{review.authorId === user.id ? `Written for ${review.subject.name}` : `Received from ${review.author.name}`}</span><span className="font-bold text-[color:var(--px-text)]">{review.rating} / 5</span></div>
          <h3 className="mt-2 break-words font-bold text-[color:var(--px-text)]">{review.title}</h3>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[color:var(--px-text)]">{review.body}</p>
          <p className="mt-2 text-xs text-[color:var(--px-text-muted)]">{review.createdAt.toLocaleDateString()} · {review.visibility.toLowerCase()}</p>
        </Card>)}
      </section>
    </AppSection>
  );
}
