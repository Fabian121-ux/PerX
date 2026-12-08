import { redirect, unstable_rethrow } from "next/navigation";
import type { OpportunityType } from "@/generated/prisma/enums";
import { DiscoverExperience } from "@/components/discover/discover-experience";
import { getCurrentUser } from "@/lib/auth/session";
import { getCategoriesResult, getOpportunityFeedResult } from "@/lib/data/opportunities";
import { getPublicOpportunityPage } from "@/lib/data/public-opportunities";
import { getPeopleDirectory } from "@/lib/data/people";
import { getSavedOpportunityIds } from "@/lib/data/home-feed-view";
import { getPrisma } from "@/lib/db/prisma";
import { getResolvedDataMode } from "@/lib/env";

export default async function AppDiscoverPage({ searchParams }: {
  searchParams: Promise<{ category?: string; q?: string; sort?: string; type?: string; cursor?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const raw = await searchParams;
  const clean = (value: unknown, limit: number) => typeof value === "string" ? value.trim().slice(0, limit) || undefined : undefined;
  const params = { category: clean(raw.category, 80), q: clean(raw.q, 100), type: clean(raw.type, 40), cursor: clean(raw.cursor, 128) };
  const peopleView = params.type === "PEOPLE" || params.type === "FOUNDERS";
  const type = getOpportunityFilterType(params.type);
  const mock = getResolvedDataMode() === "mock";
  const [opportunitiesResult, categoriesResult, peopleResult] = await Promise.allSettled([
    peopleView ? Promise.resolve({ items: [], nextCursor: null, cursor: null, unavailable: false }) :
      mock ? getOpportunityFeedResult({ category: params.category, q: params.q, type }).then((result) => ({ items: result.opportunities, nextCursor: null, cursor: null, unavailable: result.unavailable })) :
      getPublicOpportunityPage({ category: params.category, q: params.q, type, viewerId: user.id, cursor: params.cursor, pageSize: 20 }).then((page) => ({ ...page, unavailable: false })),
    getCategoriesResult(),
    mock ? Promise.resolve({ people: [], nextCursor: null }) :
      getPeopleDirectory(user.id, { q: params.q, role: params.type === "FOUNDERS" ? "FOUNDER" : undefined, cursor: peopleView ? params.cursor : undefined }),
  ]);
  for (const result of [opportunitiesResult, categoriesResult, peopleResult]) {
    if (result.status === "rejected") {
      unstable_rethrow(result.reason);
      console.error("[ptahx:discovery] query unavailable");
    }
  }
  const opportunityPage = opportunitiesResult.status === "fulfilled" ? opportunitiesResult.value : null;
  const peoplePage = peopleResult.status === "fulfilled" ? peopleResult.value : null;
  const profiles = (peoplePage?.people ?? []).map((person) => ({
    headline: person.headline, imageUrl: person.imageUrl, name: person.name,
    role: person.roles[0] ?? "PtahX member", trust: person.trust, username: person.username,
  }));
  const ids = (opportunityPage?.items ?? []).flatMap(item => item.id ? [item.id] : []);
  // Batch only the currently visible listing IDs, scoped to the authenticated viewer.
  const savedIds = mock ? null : await getSavedOpportunityIds(getPrisma().opportunityBookmark, user.id, ids).catch(() => null);
  return (
    <DiscoverExperience basePath="/app/discover" mode="app"
      categories={categoriesResult.status === "fulfilled" ? categoriesResult.value.categories : []}
      bookmarkState={savedIds ? { viewerId: user.id, savedIds } : null}
      opportunities={opportunityPage?.items ?? []} profiles={profiles} params={params}
      dataUnavailable={peopleView ? !peoplePage : !opportunityPage || opportunityPage.unavailable}
      pagination={{ cursor: params.cursor, nextCursor: peopleView ? peoplePage?.nextCursor : opportunityPage?.nextCursor }}
    />
  );
}

function getOpportunityFilterType(type?: string): OpportunityType | undefined {
  const normalized = type === "MARKETPLACE" ? "PRODUCT" : type;
  const allowed = ["JOB", "FREELANCE_PROJECT", "STARTUP", "COFOUNDER", "PARTNERSHIP", "SERVICE", "PRODUCT", "PROPERTY"];
  return allowed.includes(normalized ?? "") ? normalized as OpportunityType : undefined;
}
