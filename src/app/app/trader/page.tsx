import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormNotice } from "@/components/ui/form-notice";
import { ActivatePendingTraderApplication } from "@/components/trader/activate-pending-application";
import { TraderApplicationForm } from "@/components/trader/trader-application-form";
import { TraderStatusRetry } from "@/components/trader/trader-status-retry";
import { requireUser } from "@/lib/auth/session";
import { maybeInjectFault } from "@/lib/testing/fault-injection";
import { opportunityCategoryOptions } from "@/lib/options";
import { getOwnTraderApplication, isTrader } from "@/lib/trader/access";

export const dynamic = "force-dynamic";

export default async function TraderPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  /**
   * CRITICAL dependency: the application status is this route's entire subject.
   *
   * "Lookup failed" and "no application exists" must stay distinct. Collapsing
   * both to `null` previously rendered the blank onboarding form during an
   * outage, which would invite a user who already has a PENDING_REVIEW
   * application to apply again. The status is unknown in that case, so the page
   * says so rather than asserting a product state it could not verify.
   */
  let application: Awaited<ReturnType<typeof getOwnTraderApplication>> = null;
  let applicationUnavailable = false;
  try {
    await maybeInjectFault("trader-application");
    application = await getOwnTraderApplication(user.id);
  } catch (error) {
    applicationUnavailable = true;
    // Route/operation/timestamp only: no Prisma text or connection detail.
    console.error("[ptahx:trader-application]", {
      operation: "getOwnTraderApplication",
      route: "/app/trader",
      timestamp: new Date().toISOString(),
    });
    void error;
  }
  const alreadyTrader = isTrader(user.roles);

  const categories = opportunityCategoryOptions.map((option) => ({
    label: option.label,
    value: option.value,
  }));

  return (
    <main className="mx-auto grid w-full max-w-xl gap-4 px-4 py-8 sm:px-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-[color:var(--px-primary)]">
          Trader access
        </p>
        <h1 className="mt-2 text-2xl font-bold text-[color:var(--px-text)]">
          {alreadyTrader
            ? "You can create on PtahX"
            : applicationUnavailable
              ? "Trader access"
              : "Become a Trader"}
        </h1>
      </div>

      {applicationUnavailable && !alreadyTrader ? (
        <Card className="grid gap-3">
          <FormNotice tone="warning">
            Trader status is temporarily unavailable.
          </FormNotice>
          <p className="text-sm leading-6 text-[color:var(--px-text-muted)]">
            We couldn&apos;t load your application status. Your existing
            application, if any, has not changed.
          </p>
          <TraderStatusRetry />
        </Card>
      ) : alreadyTrader ? (
        <Card className="grid gap-4">
          <FormNotice tone="success">
            Trading access is active on this account.
          </FormNotice>
          <ButtonLink href="/app/opportunities/new">
            Create your first opportunity
          </ButtonLink>
        </Card>
      ) : application?.status === "PENDING_REVIEW" ? (
        <Card className="grid gap-3">
          <FormNotice tone="info">
            Application received
            {application.submittedAt
              ? ` · submitted ${application.submittedAt.toLocaleDateString()}`
              : ""}
          </FormNotice>
          <p className="text-sm leading-6 text-[color:var(--px-text-muted)]">
            You can now activate trading access through our automatic eligibility checks. No manual approval is required for eligible accounts.
          </p>
          <dl className="grid gap-2 text-sm">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[color:var(--px-text-muted)]">
                What you want to trade
              </dt>
              <dd className="mt-1 text-[color:var(--px-text)]">
                {application.headline}
              </dd>
            </div>
          </dl>
          <ActivatePendingTraderApplication />
        </Card>
      ) : application?.status === "REJECTED" ||
        application?.status === "SUSPENDED" ? (
        <Card className="grid gap-3">
          <FormNotice tone="warning">
            {application.reviewerNote ??
              "Trading access is not available on this account."}
          </FormNotice>
          <ButtonLink href="/app/support" variant="secondary">
            Contact support
          </ButtonLink>
        </Card>
      ) : (
        <Card className="grid gap-4">
          {params.status === "needs-changes" ? (
            <FormNotice tone="success">
              Please update the answers below and try again.
            </FormNotice>
          ) : null}

          {application?.status === "NEEDS_CHANGES" ? (
            <FormNotice tone="warning">
              {application.reviewerNote ??
                "Your application needs a little more detail."}
            </FormNotice>
          ) : null}

          <TraderApplicationForm
            categories={categories}
            /*
              `experience` was passed as `undefined` while the two short fields
              beside it were passed through. React resets an uncontrolled
              `<form action>` once the action settles, so every field falls back
              to its `defaultValue` - and the longest answer, the one that takes
              real effort to write, was the only one discarded. That happened on
              ANY failed submit, including a validation error that never reached
              the database.
            */
            defaults={
              application
                ? {
                    experience: application.experience,
                    headline: application.headline,
                    tradeCategory: application.tradeCategory,
                  }
                : undefined
            }
          />
        </Card>
      )}
    </main>
  );
}
