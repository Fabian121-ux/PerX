import Link from "next/link";
import {
  Building2,
  BriefcaseBusiness,
  Grid2X2,
  Handshake,
  Search,
  ShieldCheck,
  ShoppingBag,
  UserRound,
  Users,
} from "lucide-react";

import { WorkNavigation } from "@/components/workspace/work-navigation";
import { MobileFilterDrawer } from "@/components/discover/filter-drawer";
import { OpportunityCard } from "@/components/opportunity-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/card";
import { Input } from "@/components/ui/form";
import {
  trustBadgeClassName,
  type PublicTrustSummary,
} from "@/lib/trust/engine";

type DiscoverOpportunity = Parameters<typeof OpportunityCard>[0]["opportunity"];

type DiscoverCategory = {
  name: string;
  slug: string;
};

type DiscoverProfile = {
  headline: string;
  imageUrl?: string | null;
  name: string;
  role: string;
  trust: PublicTrustSummary;
  username: string;
};

export function DiscoverExperience({
  basePath,
  categories,
  dataUnavailable = false,
  mode = "public",
  opportunities,
  params = {},
  profiles = [],
  pagination,
  bookmarkState,
}: {
  basePath: "/discover" | "/app/discover" | "/market" | "/preview/discover";
  categories: DiscoverCategory[];
  dataUnavailable?: boolean;
  mode?: "public" | "app" | "preview";
  opportunities: DiscoverOpportunity[];
  params?: { category?: string; q?: string; sort?: string; type?: string };
  profiles?: DiscoverProfile[];
  pagination?: { cursor?: string | null; nextCursor?: string | null };
  bookmarkState?: { viewerId: string; savedIds: ReadonlySet<string> } | null;
}) {
  const typeTabs = [
    { icon: Grid2X2, label: "All", value: "" },
    { icon: BriefcaseBusiness, label: "Opportunities", value: "OPPORTUNITY" },
    { icon: UserRound, label: "People", value: "PEOPLE" },
    ...(mode === "app" ? [{ icon: Users, label: "Founders", value: "FOUNDERS" }, { icon: Building2, label: "Startups", value: "STARTUP" }, { icon: Handshake, label: "Cofounders", value: "COFOUNDER" }, { icon: BriefcaseBusiness, label: "Freelance", value: "FREELANCE_PROJECT" }] : []),
    { icon: BriefcaseBusiness, label: "Work", value: "JOB" },
    { icon: UserRound, label: "Services", value: "SERVICE" },
    { icon: Handshake, label: "Partnerships", value: "PARTNERSHIP" },
    { icon: Building2, label: "Businesses", value: "BUSINESS" },
    { icon: ShoppingBag, label: "Marketplace", value: "MARKETPLACE" },
  ];
  const activeType = params.type ?? "";
  const showPeople = activeType === "PEOPLE" || (mode === "app" && activeType === "FOUNDERS");
  const unavailableView =
    activeType === "BUSINESS"
      ? "Businesses"
      : activeType === "MARKETPLACE" && mode !== "app"
        ? "Marketplace"
        : null;
  const resultCount = showPeople
    ? profiles.length
    : unavailableView
      ? 0
      : opportunities.length;

  const tabHref = (value: string) => {
    const searchParams = new URLSearchParams();
    if (value) searchParams.set("type", value);
    if (params.q) searchParams.set("q", params.q);
    if (params.category) searchParams.set("category", params.category);
    if (params.sort) searchParams.set("sort", params.sort);
    const query = searchParams.toString();
    return query ? `${basePath}?${query}` : basePath;
  };

  const shellHref = (slug: string) => {
    return mode === "preview"
      ? `${basePath}?opportunity=${encodeURIComponent(slug)}`
      : undefined;
  };

  return (
    <div className="grid w-full min-w-0 max-w-full grid-cols-1 gap-5" data-testid="discover-layout">
      {mode === "app" ? <WorkNavigation current="discover" flat /> : null}
      <header className="grid min-w-0 grid-cols-1 gap-4 border-b border-[color:var(--px-border)] pb-4">
        <div>
          <h1 className="[overflow-wrap:anywhere] text-2xl font-black tracking-tight text-[color:var(--px-text)] sm:text-3xl">
            Find people and opportunities
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[color:var(--px-text-muted)]">
            Discover founders, collaborators, projects, products and services.
          </p>
        </div>
        <form action={basePath} aria-label="Search discovery" className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2" data-testid="discover-search">
          <Input
            aria-label="Search people or listings"
            className="min-h-12"
            data-tour="discover-search"
            defaultValue={params.q}
            name="q"
            placeholder="Search people or listings"
          />
          {params.type ? <input name="type" type="hidden" value={params.type} /> : null}
          {params.category ? <input name="category" type="hidden" value={params.category} /> : null}
          {params.sort ? <input name="sort" type="hidden" value={params.sort} /> : null}
          <Button className="min-h-12 shrink-0 gap-2 px-3 sm:px-5" type="submit">
            <Search aria-hidden className="shrink-0" size={18} />
            Search
          </Button>
        </form>
        <nav aria-label="Discovery categories" className="dashboard-scroll flex min-w-0 max-w-full gap-2 overflow-x-auto px-1 pb-2 pt-1 sm:flex-wrap" data-testid="discover-categories">
          {typeTabs.map((tab) => {
            const active = activeType === tab.value;
            const Icon = tab.icon;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${active ? "border-[color:var(--px-primary)] bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]" : "border-[color:var(--px-border)] text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-surface-soft)] hover:text-[color:var(--px-text)]"}`}
                href={tabHref(tab.value)}
                key={tab.label}
                prefetch={false}
              >
                <Icon aria-hidden className="shrink-0" size={16} />
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <section aria-labelledby="discover-results-heading" className="min-w-0" data-testid="discover-results">
        {dataUnavailable ? (
          <div role="status" className="mb-4 border-l-2 border-[color:var(--px-border-strong)] px-3 py-2 text-[color:var(--px-text)]">
            <h2 className="text-sm font-bold">Discovery is temporarily unavailable</h2>
            <p className="mt-1 text-sm leading-6 text-[color:var(--px-text-muted)]">
              Discovery could not reach the database. Please try again shortly.
            </p>
          </div>
        ) : null}
        <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="discover-results-heading" className="text-base font-bold text-[color:var(--px-text)]">
              {showPeople ? "People" : unavailableView ?? "Results"}
            </h2>
            <p className="[overflow-wrap:anywhere] text-xs text-[color:var(--px-text-muted)]">
              {dataUnavailable ? "Results unavailable" : `${resultCount} results on this page · Newest first`}
              {params.category ? ` · ${categories.find(category => category.slug === params.category)?.name ?? params.category}` : ""}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {params.q || params.category || activeType ? (
              <Link href={basePath} prefetch={false} className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-[color:var(--px-primary-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-[color:var(--px-focus)]">Clear filters</Link>
            ) : null}
            <MobileFilterDrawer basePath={basePath} categories={categories} params={params} />
          </div>
        </div>
        {bookmarkState === null && !showPeople && opportunities.length ? <p role="status" className="mb-3 text-sm text-[color:var(--px-text-muted)]">Saved status is temporarily unavailable. Refresh to try again.</p> : null}
        {showPeople ? (
          profiles.length ? (
            <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-x-6 gap-y-2" data-testid="discover-result-grid">
              {profiles.map((profile) => (
                <PersonDiscoveryCard key={profile.username} mode={mode} profile={profile} />
              ))}
            </div>
          ) : (
            <EmptyState body={dataUnavailable ? "Member discovery is temporarily unavailable. Please try again." : "No matching member profiles were found. Members can hide their profiles at any time in Profile settings. Your own profile and blocked accounts are not shown here."} title={dataUnavailable ? "People unavailable" : "No matching people"} />
          )
        ) : unavailableView ? (
          <UnavailableDiscoveryState view={unavailableView} />
        ) : opportunities.length ? (
          <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-x-6 gap-y-4" data-testid="discover-result-grid">
            {opportunities.map((opportunity) => (
              <OpportunityCard flat href={shellHref(opportunity.slug)} key={opportunity.slug} opportunity={opportunity} hideBookmark={bookmarkState === null} bookmark={bookmarkState && opportunity.id ? { viewerId: bookmarkState.viewerId, saved: bookmarkState.savedIds.has(opportunity.id) } : undefined} />
            ))}
          </div>
        ) : (
          <EmptyState body={dataUnavailable ? "The database-backed discovery feed is unavailable. No mock results were substituted." : "Try a broader search or clear one filter to see more ecosystem opportunities."} title={dataUnavailable ? "Discovery unavailable" : "No matching opportunities"} />
        )}
        {pagination && !dataUnavailable && (pagination.cursor || pagination.nextCursor) ? (
          <nav aria-label="Discovery pages" className="mt-6 flex min-w-0 flex-wrap justify-between gap-2">
            {pagination.cursor ? <Link className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--px-border)] px-4 text-sm font-bold" href={tabHref(activeType)}>First page</Link> : <span />}
            {pagination.nextCursor ? <Link className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--px-border)] px-4 text-sm font-bold" href={`${tabHref(activeType)}${tabHref(activeType).includes("?") ? "&" : "?"}cursor=${encodeURIComponent(pagination.nextCursor)}`}>Next page</Link> : null}
          </nav>
        ) : null}
      </section>
      {!showPeople && profiles.length ? (
        <section aria-labelledby="discover-people-heading" className="min-w-0 border-t border-[color:var(--px-border)] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="discover-people-heading" className="text-lg font-bold text-[color:var(--px-text)]">People to connect</h2>
            <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--px-primary-ink)] hover:underline" href={tabHref("PEOPLE")} prefetch={false}>View all people</Link>
          </div>
          <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-x-6 gap-y-2">
            {profiles.slice(0, 4).map(profile => <PersonDiscoveryCard key={profile.username} mode={mode} profile={profile} />)}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function PersonDiscoveryCard({
  mode,
  profile,
}: {
  mode: "public" | "app" | "preview";
  profile: DiscoverProfile;
}) {
  const initials = profile.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const href =
    mode === "preview"
      ? "/preview/profile"
      : `/u/${encodeURIComponent(profile.username)}`;

  return (
    <article data-testid="discover-person" className="flex min-w-0 flex-col justify-between gap-3 border-b border-[color:var(--px-border)] py-4">
      <div>
        <Link
          className="flex items-start gap-3 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
          href={href}
          aria-label={`View ${profile.name} profile`}
        >
          {profile.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              alt={`${profile.name} profile photo`}
              className="h-14 w-14 shrink-0 rounded-full bg-[color:var(--px-muted)] object-cover"
              src={profile.imageUrl}
            />
          ) : (
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[color:var(--px-primary)] text-base font-black text-white">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="[overflow-wrap:anywhere] text-base font-bold text-[color:var(--px-text)]">
              {profile.name}
            </h2>
            <p className="mt-1 line-clamp-2 [overflow-wrap:anywhere] text-sm leading-6 text-[color:var(--px-text-muted)]">
              {profile.headline}
            </p>
          </div>
        </Link>
        <div className="mt-3 flex min-w-0 flex-wrap gap-2">
          <Badge>{profile.role}</Badge>
          <Badge className={trustBadgeClassName(profile.trust.level)}>
            <ShieldCheck aria-hidden className="mr-1" size={13} />
            {profile.trust.label}
          </Badge>
        </div>
      </div>
      <Link
        className="inline-flex min-h-11 items-center justify-center rounded-[var(--px-radius-sm)] bg-[color:var(--px-primary)] px-4 text-sm font-bold text-white transition hover:bg-[color:var(--px-primary-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
        href={href}
      >
        View profile
      </Link>
    </article>
  );
}

function UnavailableDiscoveryState({ view }: { view: string }) {
  const marketplace = view === "Marketplace";

  return (
    <section className="grid min-w-0 gap-4 border-b border-[color:var(--px-border)] py-8 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-[var(--px-radius-sm)] bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary)]">
        {marketplace ? (
          <ShoppingBag aria-hidden size={22} />
        ) : (
          <Building2 aria-hidden size={22} />
        )}
      </div>
      <div>
        <h2 className="text-lg font-black text-[color:var(--px-text)]">
          {view} discovery is coming later
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[color:var(--px-text-muted)]">
          {marketplace
            ? "PtahX commercial listings remain enquiry-based during beta. Checkout, payment, escrow and settlement are not active."
            : "Business discovery is being prepared as a dedicated beta surface. No fixture businesses were substituted for live data."}
        </p>
      </div>
    </section>
  );
}
