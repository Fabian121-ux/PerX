import { notFound, redirect } from "next/navigation";

import { AppSection } from "@/components/app-section";
import { ButtonLink } from "@/components/ui/button";
import { DealSubmitButton } from "@/components/deals/deal-submit-button";
import { FormNotice } from "@/components/ui/form-notice";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { approveDeliveryAction, submitDeliveryAction } from "@/features/deals/actions";
import { getCurrentUser } from "@/lib/auth/session";
import { getDealForUser } from "@/lib/data/app";
import { hasCapability } from "@/lib/permissions/capabilities";
import { getDeliveryApprovalDecision } from "@/features/deals/authorization";

export default async function DeliveriesPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams?: Promise<{ error?: string }> }) {
  const { dealId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const { error } = (await searchParams) ?? {};
  const deal = await getDealForUser(dealId, user.id);
  if (!deal) notFound();
  const product = deal.proposal?.opportunity?.type === "PRODUCT";
  const participant = deal.participants.find(
    (entry: { userId: string }) => entry.userId === user.id,
  );
  const participantRole = participant?.role.toLocaleLowerCase();
  const canTransition = hasCapability(user.roles, "deal:transition:participant");
  const canSubmit = canTransition && ["freelancer", "provider", "seller"].includes(
    participantRole ?? "",
  );
  const canApprove = canTransition && ["client", "buyer"].includes(participantRole ?? "");
  const activeMilestones = deal.milestones.filter(
    (milestone: { status: string }) => milestone.status === "IN_PROGRESS",
  );
  const submittedMilestone = deal.milestones.find(
    (milestone: { status: string }) => milestone.status === "SUBMITTED",
  );

  const deliveries = (deal.deliveries ?? []) as { id: string; milestoneId: string | null; title: string; notes: string; status: string; createdAt: Date }[];
  const awaitingReview = deliveries.filter((item) => item.milestoneId === submittedMilestone?.id && item.status === "SUBMITTED");
  const reviewDelivery = awaitingReview.length === 1 ? awaitingReview[0] : undefined;
  const approvalAllowed = canApprove && !!submittedMilestone && !!reviewDelivery &&
    getDeliveryApprovalDecision(deal, user.id, submittedMilestone.id).allowed;

  return (
    <AppSection description={product ? "Coordinate product fulfillment, record delivery details and review the agreed milestone. Courier booking is not handled by PtahX yet." : "Authorized providers submit milestone work and clients record review decisions. Payment is not active for provider-disabled Deals."} title={product ? "Manage product delivery" : "Deliveries"}>
      <div className="mb-4 flex flex-wrap gap-2"><ButtonLink variant="secondary" href={`/app/deals/${deal.id}`}>Back to agreement</ButtonLink></div>
      {product ? <Card className="space-y-3">
        <h2 className="font-black text-[color:var(--px-text)]">Arrange and track delivery</h2>
        <p className="text-sm leading-6 text-[color:var(--px-text-muted)]">Agree delivery arrangements in your Deal discussion. A seller can record the completed fulfillment milestone below, and the buyer can review it. This does not book a courier, verify dispatch, or confirm payment.</p>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/app/track?deal=${encodeURIComponent(deal.id)}`}>Track this product</ButtonLink>
          <ButtonLink href="/app/logistics" variant="secondary">Find logistics partners</ButtonLink>
          <ButtonLink href={`/app/deals/${deal.id}`} variant="secondary">Open agreement and discussion</ButtonLink>
        </div>
        <p className="text-xs leading-5 text-[color:var(--px-text-muted)]">A tracking reference you enter in milestone notes is seller-reported, not carrier-verified. Do not enter private addresses or payment details in these records.</p>
      </Card> : null}
      {error ? <FormNotice className="mb-4" tone="warning">{error === "check-delivery-fields" ? "Check the delivery fields and try again." : "That action is not available for the current agreement state. Review the latest details below."}</FormNotice> : null}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="font-semibold text-[color:var(--px-text)]">{product ? "Record fulfillment for review" : "Submit delivery"}</h2>
          {canSubmit && deal.status === "IN_PROGRESS" && activeMilestones.length ? (
            <form action={submitDeliveryAction} className="mt-4 grid gap-4">
              <input name="dealId" type="hidden" value={deal.id} />
              <Field label="Milestone">
                <Select name="milestoneId" required>
                  {activeMilestones.map((milestone: { id: string; title: string }) => (
                    <option key={milestone.id} value={milestone.id}>
                      {milestone.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Title">
                <Input maxLength={140} name="title" placeholder={product ? "e.g. Product handed over" : undefined} required />
              </Field>
              <Field label="Notes">
                <Textarea maxLength={2000} name="notes" placeholder={product ? "Record completed fulfillment details and any courier reference, if available." : undefined} required />
              </Field>
              <DealSubmitButton label={product ? "Submit fulfillment for review" : "Submit delivery"} pendingLabel="Submitting…" />
            </form>
          ) : (
            <p className="mt-4 rounded-xl bg-[color:var(--px-muted)] p-3 text-sm leading-6 text-[color:var(--px-text-muted)]">
              {canSubmit
                ? product ? "No milestone is currently open for fulfillment. You can still use the agreement discussion to coordinate delivery." : "No milestone is currently open for delivery."
                : "Only the assigned provider can submit milestone work."}
            </p>
          )}
        </Card>
        <Card>
          <h2 className="font-semibold text-[color:var(--px-text)]">Approval</h2>
          <p className="mt-2 text-sm leading-6 text-[color:var(--px-text-muted)]">Approval records a review decision against the submitted milestone. It does not claim that funds were collected, held, or released.</p>
          {reviewDelivery ? (
            <article className="mt-4 rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface-soft)] p-4">
              <p className="text-xs font-semibold text-[color:var(--px-text-muted)]">Submitted work · {submittedMilestone?.title}</p>
              <h3 className="mt-2 break-words font-bold text-[color:var(--px-text)]">{reviewDelivery.title}</h3>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-[color:var(--px-text)]">{reviewDelivery.notes}</p>
            </article>
          ) : deal.status === "SUBMITTED" ? <FormNotice className="mt-4" tone="warning">The submitted delivery record could not be identified. Approval is unavailable until the record is resolved.</FormNotice> : null}
          {approvalAllowed && submittedMilestone ? (
            <form action={approveDeliveryAction} className="mt-4">
              <input name="dealId" type="hidden" value={deal.id} />
              <input name="milestoneId" type="hidden" value={submittedMilestone.id} />
              <DealSubmitButton label="Approve submitted milestone" pendingLabel="Recording approval…" />
            </form>
          ) : (
            <p className="mt-4 rounded-xl bg-[color:var(--px-muted)] p-3 text-sm leading-6 text-[color:var(--px-text-muted)]">
              {canApprove
                ? deal.status === "SUBMITTED" && reviewDelivery
                  ? "Approval is unavailable for your account or this milestone. Review the latest agreement state."
                  : "No submitted milestone is awaiting your review."
                : "Only the client or buyer can approve submitted work."}
            </p>
          )}
        </Card>
      </div>
      <Card className="mt-5">
        <h2 className="font-semibold text-[color:var(--px-text)]">Delivery history</h2>
        {deliveries.length ? <ul className="mt-3 grid gap-3">{[...deliveries].sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map((item) => <li className="rounded-xl border border-[color:var(--px-border)] p-3" key={item.id}><p className="break-words font-semibold text-[color:var(--px-text)]">{item.title}</p><p className="mt-1 text-xs text-[color:var(--px-text-muted)]">{item.status.replaceAll("_", " ").toLowerCase()}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm text-[color:var(--px-text)]">{item.notes}</p></li>)}</ul> : <p className="mt-3 text-sm text-[color:var(--px-text-muted)]">No deliveries recorded yet.</p>}
      </Card>
    </AppSection>
  );
}
