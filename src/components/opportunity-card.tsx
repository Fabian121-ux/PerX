import Link from "next/link";
import Image from "next/image";
import {
  Bookmark,
  CalendarDays,
  ChevronRight,
  MapPin,
  ShieldCheck,
} from "lucide-react";

import { FeedSaveButton } from "@/components/dashboard/feed-save-button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getTemporaryOpportunityImage } from "@/lib/data/temporary-images";
import { formatBudgetRange } from "@/lib/money";
import { bookmarkOpportunityAction } from "@/features/opportunities/actions";
import { calculateTrustSummary, trustBadgeClassName } from "@/lib/trust/engine";
import type { TrustRecordEvidence } from "@/lib/trust/records";
import { getCanonicalOpportunityPath } from "@/lib/data/opportunity-path";

type OpportunityCardProps = {
  flat?: boolean;
  bookmark?: { viewerId: string; saved: boolean };
  hideBookmark?: boolean;
  href?: string;
  opportunity: {
    id?: string;
    slug: string;
    title: string;
    summary: string;
    type: string;
    location?: string | null;
    remote?: boolean;
    budgetMinMinor?: bigint | number | string | null;
    budgetMaxMinor?: bigint | number | string | null;
    currency?: string;
    imageAlt?: string;
    imageUrl?: string;
    images?: { isCover?: boolean; url: string }[];
    publishedAt?: Date | string | null;
    skills?: string[];
    category?: { name: string; slug: string } | null;
    owner?: {
      emailVerifiedAt?: Date | string | null;
      name: string;
      profile?: {
        averageRating?: unknown;
        completedDeals?: number | string | null;
        profileCompleteness?: number | string | null;
      } | null;
      trustRecordEvidence?: TrustRecordEvidence;
      username?: string;
      verificationStatus?: string | null;
    } | null;
  };
};

export function OpportunityCard({ flat = false, href, opportunity, bookmark, hideBookmark = false }: OpportunityCardProps) {
  const trust = calculateTrustSummary({
    averageRating: opportunity.owner?.trustRecordEvidence?.averageRating ?? 0,
    completedDeals:
      opportunity.owner?.trustRecordEvidence?.completedAgreements ?? 0,
    emailVerifiedAt: opportunity.owner?.emailVerifiedAt ?? null,
    profileCompleteness: opportunity.owner?.profile?.profileCompleteness ?? 0,
    verificationStatus: opportunity.owner?.verificationStatus ?? null,
  });
  const temporaryImage = getTemporaryOpportunityImage(opportunity.slug);
  const coverImage =
    opportunity.images?.find((image) => image.isCover) ?? opportunity.images?.[0];
  const imageSrc = opportunity.imageUrl ?? coverImage?.url ?? temporaryImage.src;
  const imageAlt = opportunity.imageAlt ?? temporaryImage.alt;
  const ownerName = opportunity.owner?.name ?? "PtahX member";
  const ownerInitials = (opportunity.owner?.name ?? "PtahX")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const Surface = flat ? "article" : Card;
  return (
    <Surface className={flat ? "relative min-w-0 border-b border-[color:var(--px-border)] pb-3" : "relative overflow-hidden p-0 transition hover:border-[color:var(--px-border-strong)] hover:shadow-[var(--px-shadow-strong)]"}>
      {opportunity.id && bookmark ? (
        <div className={flat ? "absolute right-1 top-2 z-20" : "absolute right-4 top-4 z-20"}>
          <FeedSaveButton iconOnly initialSaved={bookmark.saved} itemLabel={opportunity.title} opportunityId={opportunity.id} viewerId={bookmark.viewerId} />
        </div>
      ) : opportunity.id && !hideBookmark ? (
        <form action={bookmarkOpportunityAction} className={flat ? "absolute right-1 top-2 z-20" : "absolute right-4 top-4 z-20"}>
          <input name="opportunityId" type="hidden" value={opportunity.id} />
          <button
            aria-label={`Save ${opportunity.title}`}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[color:var(--px-border)] bg-[color:var(--px-surface)] text-[color:var(--px-text-muted)] shadow-sm transition hover:bg-[color:var(--px-surface-soft)] hover:text-[color:var(--px-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
            type="submit"
          >
            <Bookmark aria-hidden size={17} />
          </button>
        </form>
      ) : null}
      <Link
        className="group grid min-w-0 grid-cols-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--px-focus)]"
        href={href ?? getCanonicalOpportunityPath(opportunity.slug)}
      >
        <div className={flat ? "grid min-w-0 grid-cols-1 gap-3 py-2 pr-14" : "grid gap-4 p-5 pr-16"}>
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[color:var(--px-primary)] text-sm font-black text-white">
              {ownerInitials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-black text-[color:var(--px-text)]">
                {ownerName}
              </p>
              <p className="mt-0.5 truncate text-xs font-semibold text-[color:var(--px-text-muted)]">
                {opportunity.category?.name ?? "Opportunity owner"}
              </p>
            </div>
          </div>
        </div>

        <div className={flat ? "relative aspect-video w-full min-w-0 overflow-hidden rounded-xl bg-[color:var(--px-muted)]" : "relative mx-5 h-32 overflow-hidden rounded-[14px] bg-[color:var(--px-muted)]"}>
          <Image
            src={imageSrc}
            alt={imageAlt}
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105"
            sizes="(max-width: 768px) 100vw, (max-width: 1280px) 50vw, 33vw"
          />
        </div>

        <div className={flat ? "grid min-w-0 grid-cols-1 gap-3 pt-3" : "grid gap-4 p-5"}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="capitalize">
              {opportunity.type.replaceAll("_", " ").toLowerCase()}
            </Badge>
            {opportunity.owner ? (
              <Badge className={trustBadgeClassName(trust.level)}>
                <ShieldCheck aria-hidden className="mr-1" size={13} />
                {trust.shortLabel}
              </Badge>
            ) : null}
          </div>

          <div>
            <h2 className="[overflow-wrap:anywhere] text-lg font-black leading-snug text-[color:var(--px-text)] transition-colors group-hover:text-[color:var(--px-primary)]">
              {opportunity.title}
            </h2>
            <p className="mt-2 line-clamp-3 [overflow-wrap:anywhere] text-sm leading-6 text-[color:var(--px-text-muted)]">
              {opportunity.summary}
            </p>
          </div>

          <div className={flat ? "grid min-w-0 grid-cols-1 gap-2 text-sm" : "grid gap-2 rounded-[var(--px-radius-sm)] bg-[color:var(--px-surface-soft)] p-3 text-sm"}>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[color:var(--px-text-muted)]">
                Compensation
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere] text-right font-black text-[color:var(--px-text)]">
                {formatBudgetRange(
                  opportunity.budgetMinMinor,
                  opportunity.budgetMaxMinor,
                  opportunity.currency ?? "NGN",
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[color:var(--px-text-muted)]">
              <span className="inline-flex min-w-0 items-center gap-1 [overflow-wrap:anywhere]">
                <MapPin aria-hidden className="shrink-0" size={13} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{opportunity.remote
                  ? "Remote"
                  : opportunity.location || "Location set by owner"}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <CalendarDays aria-hidden size={13} />
                {formatPostedAt(opportunity.publishedAt)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(opportunity.skills ?? []).slice(0, 4).map((skill) => (
              <span
                className="max-w-full [overflow-wrap:anywhere] rounded-full bg-[color:var(--px-muted)] px-3 py-1 text-xs font-semibold text-[color:var(--px-text-muted)]"
                key={skill}
              >
                {skill}
              </span>
            ))}
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-[color:var(--px-border)] pt-4 text-sm">
            <span className="font-semibold text-[color:var(--px-text-muted)]">
              Enquiry first
            </span>
            <span className="inline-flex items-center font-black text-[color:var(--px-primary)]">
              View details
              <ChevronRight aria-hidden className="ml-1" size={16} />
            </span>
          </div>
        </div>
      </Link>
    </Surface>
  );
}

function formatPostedAt(value: Date | string | null | undefined) {
  if (!value) return "Recently listed";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently listed";

  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));

  if (diffDays < 1) return "Today";
  if (diffDays === 1) return "1 day ago";
  if (diffDays < 30) return `${diffDays} days ago`;

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
