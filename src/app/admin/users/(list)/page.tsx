import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button, ButtonLink } from "@/components/ui/button";

import { AdminList, AdminSection } from "@/components/admin-section";
import { CursorPagination } from "@/components/cursor-pagination";
import { requireCapabilityOrNotFound } from "@/lib/auth/session";
import { getAdminUsersPage } from "@/lib/data/admin";
import type { AdminUserSummary } from "@/lib/data/providers/interfaces";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; q?: string }>;
}) {
  await requireCapabilityOrNotFound("users:read");
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const cursor = typeof params.cursor === "string" ? params.cursor : undefined;
  const page = await getAdminUsersPage({ cursor, pageSize: 20, query }).catch((error: unknown) => {
    unstable_rethrow(error);
    console.error("[ptahx:admin-users] directory unavailable");
    return null;
  });
  const basePath = query ? `/admin/users?q=${encodeURIComponent(query)}` : "/admin/users";

  return (
    <AdminSection
      description="Review current account availability, authorization roles, verification, and bounded persisted activity. Enforcement history and role administration are outside this view."
      title="Users"
    >
      <Card>
        <form action="/admin/users" className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-sm font-semibold text-[color:var(--px-text)]">Find an account
            <input name="q" type="search" maxLength={100} defaultValue={query} placeholder="Exact username, email or account ID" className="mt-2 block min-h-11 w-full rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-3 text-sm" />
          </label>
          <Button type="submit">Search</Button>
          {query ? <ButtonLink href="/admin/users" variant="secondary">Clear</ButtonLink> : null}
        </form>
        <p className="mt-2 text-xs text-[color:var(--px-text-muted)]">Exact matches use existing unique account indexes. Open an account before taking administrative action.</p>
      </Card>
      {!page ? <Card><p role="status">User records are temporarily unavailable, or the page link is invalid.</p><ButtonLink href={basePath} variant="secondary">Try first page</ButtonLink></Card> : <>
      <AdminList
        empty={query ? "No matching account" : "No users"}
        items={page.items}
        render={(item) => <AdminRecord item={item} />}
      />
      <CursorPagination
        basePath={basePath}
        cursor={page.cursor}
        label="Admin users pagination"
        nextCursor={page.nextCursor}
      />
      </>}
    </AdminSection>
  );
}

function AdminRecord({ item }: { item: AdminUserSummary }) {
  return (
    <article className="grid gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-bold text-[color:var(--px-text)]">
            {/*
              Navigation only. This list stays free of mutation controls - no
              forms, inputs or submit buttons - so an account action always
              happens on the detail record, where the capability is re-checked
              and the change is audited against a named user.
            */}
            <Link className="hover:underline" href={`/admin/users/${item.id}`}>
              {item.name}
            </Link>
          </h2>
          <p className="mt-1 break-all text-sm text-[color:var(--px-text-muted)]">
            @{item.username} · {item.email}
          </p>
        </div>
        <span className={accountStateClass(item.accountState)}>
          {humanize(item.accountState)}
        </span>
      </div>

      <div className="flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-wide">
        <span className="rounded-full bg-[color:var(--px-primary-soft)] px-2.5 py-1 text-[color:var(--px-primary)]">
          {humanize(item.verificationStatus)}
        </span>
        <span className="rounded-full bg-[color:var(--px-muted)] px-2.5 py-1 text-[color:var(--px-text-muted)]">
          {humanize(item.accountClassification)}
        </span>
        {item.roles.map((role) => (
          <span
            className="rounded-full border border-[color:var(--px-border)] px-2.5 py-1 text-[color:var(--px-text-muted)]"
            key={role.name}
          >
            {role.label}
          </span>
        ))}
      </div>

      {item.activeRestrictions.length ? (
        <div className="flex flex-wrap gap-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
          {item.activeRestrictions.map((restriction) => (
            <span
              className="rounded-full bg-amber-500/10 px-2.5 py-1"
              key={restriction.kind}
            >
              {humanize(restriction.kind)} restricted until{" "}
              {restriction.until.toLocaleString()}
            </span>
          ))}
        </div>
      ) : null}

      <p className="text-sm text-[color:var(--px-text-muted)]">
        {item.activity.ownedOpportunities} opportunities ·{" "}
        {item.activity.completedAgreements} completed agreements ·{" "}
        {item.activity.publicReviewsReceived} public reviews
      </p>
      <p className="text-xs text-[color:var(--px-text-muted)]">
        Joined {item.createdAt.toLocaleDateString()}
        {item.accountState === "SUSPENDED" && item.suspendedUntil
          ? ` · Suspension ends ${item.suspendedUntil.toLocaleString()}`
          : ""}
      </p>
    </article>
  );
}

function humanize(value: string) {
  return value.toLocaleLowerCase().replaceAll("_", " ");
}

function accountStateClass(state: AdminUserSummary["accountState"]) {
  const base =
    "w-fit rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide";
  return state === "ACTIVE"
    ? `${base} bg-emerald-500/10 text-emerald-700 dark:text-emerald-200`
    : `${base} bg-red-500/10 text-red-700 dark:text-red-200`;
}
