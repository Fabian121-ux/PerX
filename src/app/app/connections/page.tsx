import {
  Flag,
  Inbox,
  MessageCircle,
  Search,
  Send,
  ShieldBan,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AppSection } from "@/components/app-section";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { Input } from "@/components/ui/form";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import {
  acceptConnectionAction,
  blockUserAction,
  cancelConnectionRequestAction,
  disconnectAction,
  rejectConnectionAction,
  requestConnectionAction,
  startConversationAction,
  unblockUserAction,
} from "@/features/network/actions";
import {
  CONNECTION_COPY,
  CONNECTION_DISCOVER_LIMIT,
  getConnectedLabel,
  getConnectionTabCounts,
  getConnectionsTabData,
  normalizeConnectionsQuery,
  type NetworkEntry,
} from "@/features/network/data";
import {
  buildConnectionsPath,
  normalizeConnectionsTab,
  type ConnectionSearchParam,
  type ConnectionTab,
} from "@/features/network/routes";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const tabs: {
  icon: typeof Search;
  key: ConnectionTab;
  label: string;
}[] = [
  { icon: Search, key: "discover", label: "Discover People" },
  { icon: Inbox, key: "requests", label: "Connection Requests" },
  { icon: Send, key: "sent", label: "Sent Requests" },
  { icon: UsersRound, key: "connections", label: "My Connections" },
  { icon: ShieldBan, key: "blocked", label: "Blocked Users" },
];

const emptyStates: Record<ConnectionTab, { body: string; title: string }> = {
  connections: {
    body: "Accepted connections with eligible PtahX members will appear here. Private profiles stay hidden from discovery.",
    title: "No connections yet",
  },
  discover: {
    body: "Try another search or check back as more eligible members make their profiles visible.",
    title: "No discoverable people found",
  },
  requests: {
    body: "Eligible incoming connection requests will appear here.",
    title: "No connection requests",
  },
  sent: {
    body: "Connection requests you send will appear here while they are pending.",
    title: "No sent requests",
  },
  blocked: {
    body: "Members you block will appear here until you choose to unblock them.",
    title: "No blocked users",
  },
};

export default async function ConnectionsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: ConnectionSearchParam;
    tab?: ConnectionSearchParam;
  }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const tab = normalizeConnectionsTab(params.tab);
  const rawTab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const normalizedRawTab = rawTab?.trim().toLowerCase();

  if (normalizedRawTab && normalizedRawTab !== tab) {
    redirect(buildConnectionsPath(tab, params.q));
  }

  const q = normalizeConnectionsQuery(params.q);
  const [entries, counts] = await Promise.all([
    getConnectionsTabData(user.id, tab, { q }),
    getConnectionTabCounts(user.id),
  ]);

  return (
    <AppSection
      description="Find founders, partners, clients and other eligible members. Build your network and manage requests in one place."
      title="Connections"
    >
      <nav
        aria-label="Connection sections"
        className="grid min-w-0 grid-cols-2 gap-2 border-b border-[color:var(--px-border)] pb-3 sm:flex sm:flex-wrap"
        role="tablist"
      >
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = item.key === tab;
          return (
            <Link
              aria-current={active ? "page" : undefined}
              aria-selected={active}
              className={`inline-flex min-h-12 min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold leading-5 transition-colors sm:text-sm ${
                active
                  ? "border-[color:var(--px-primary)] bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary)] sm:flex-none"
                  : "border-[color:var(--px-border)] bg-[color:var(--px-surface)] text-[color:var(--px-text-muted)] hover:border-[color:var(--px-border-strong)] hover:text-[color:var(--px-text)] sm:flex-none"
              }`}
              href={buildConnectionsPath(
                item.key,
                item.key === "discover" ? q : undefined,
              )}
              key={item.key}
              role="tab"
            >
              <Icon aria-hidden className="shrink-0" size={17} />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                {item.label}
              </span>
              {getTabCount(item.key, counts) > 0 ? (
                <span
                  aria-label={getTabCountLabel(item.key, counts)}
                  className={`ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[10px] font-black ${
                    active
                      ? "bg-[color:var(--px-primary)] text-white"
                      : "bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary)]"
                  }`}
                >
                  {getTabCount(item.key, counts)}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {tab === "discover" ? (
        <Card className="min-w-0 p-4 sm:p-5">
          <form
            action="/app/connections"
            className="flex min-w-0 flex-col gap-3 sm:flex-row"
            role="search"
          >
            <input name="tab" type="hidden" value="discover" />
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search discoverable people</span>
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--px-text-muted)]"
                size={17}
              />
              <Input
                className="min-w-0 pl-10"
                defaultValue={q}
                maxLength={80}
                name="q"
                placeholder="Search by name, username, or headline"
              />
            </label>
            <div className="flex flex-wrap gap-2 sm:shrink-0">
              <Button className="flex-1 sm:flex-none" type="submit" variant="secondary">
                Search
              </Button>
              {q ? (
                <ButtonLink
                  className="flex-1 sm:flex-none"
                  href={buildConnectionsPath("discover")}
                  variant="ghost"
                >
                  Clear
                </ButtonLink>
              ) : null}
            </div>
          </form>
          <p className="mt-3 text-xs leading-5 text-[color:var(--px-text-muted)]">
            Showing up to {CONNECTION_DISCOVER_LIMIT} eligible results. Refine
            your search to find a specific person.
          </p>
        </Card>
      ) : null}

      {entries.length ? (
        <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {entries.map((entry) => (
            <ConnectionCard
              entry={entry}
              key={`${entry.relationship}-${entry.id}`}
            />
          ))}
        </div>
      ) : (
        <EmptyState {...emptyStates[tab]} />
      )}
    </AppSection>
  );
}

function getTabCount(key: ConnectionTab, counts: { incoming: number; sent: number; connected: number; blocked: number }) {
  if (key === "requests") return counts.incoming;
  if (key === "sent") return counts.sent;
  if (key === "connections") return counts.connected;
  if (key === "blocked") return counts.blocked;
  return 0;
}

function getTabCountLabel(key: ConnectionTab, counts: { incoming: number; sent: number; connected: number; blocked: number }) {
  const count = getTabCount(key, counts);
  if (key === "requests") return `${count} incoming requests`;
  if (key === "sent") return `${count} pending sent requests`;
  if (key === "connections") return `${count} connections`;
  return `${count} blocked members`;
}

function ConnectionCard({ entry }: { entry: NetworkEntry }) {
  return (
    <Card className="flex h-full min-w-0 flex-col gap-4 overflow-hidden p-4 sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        {entry.profileVisible === false ? <Avatar entry={entry} /> : (
          <Link aria-label={`View ${entry.name} profile`} className="shrink-0 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]" href={`/u/${encodeURIComponent(entry.username)}`}><Avatar entry={entry} /></Link>
        )}
        <div className="min-w-0 flex-1">
          {entry.profileVisible === false ? <p className="break-words font-bold text-[color:var(--px-text)]">{entry.name}</p> : (
            <Link className="block whitespace-normal break-words font-bold leading-5 text-[color:var(--px-text)] hover:underline [overflow-wrap:anywhere]" href={`/u/${encodeURIComponent(entry.username)}`}>{entry.name}</Link>
          )}
          <p className="mt-1 break-all text-xs font-semibold text-[color:var(--px-text-muted)] sm:text-sm">
            @{entry.username}
          </p>
          {entry.headline ? (
            <p className="mt-2 line-clamp-3 break-words text-sm leading-5 text-[color:var(--px-text-muted)] [overflow-wrap:anywhere]">
              {entry.headline}
            </p>
          ) : (
            <p className="mt-2 text-sm text-[color:var(--px-text-muted)]">
              PtahX member
            </p>
          )}
        </div>
      </div>

      <div className="mt-auto flex min-w-0 flex-wrap items-center gap-2 border-t border-[color:var(--px-border)] pt-3 [&>form]:min-w-0">
        {entry.requestCreatedAt ? (
          <p className="mr-auto w-full text-xs text-[color:var(--px-text-muted)]">
            {entry.relationship === "PENDING_INCOMING" ? "Received" : "Sent"}{" "}
            {entry.requestCreatedAt.toLocaleDateString()}
          </p>
        ) : null}
        {entry.relationship === "BLOCKED" ? (
          <>
            <p className="mr-auto text-xs font-semibold text-[color:var(--px-text-muted)]">
              Blocked {entry.blockedAt?.toLocaleDateString() ?? ""}
            </p>
            {entry.profileVisible !== false ? <ButtonLink href={`/u/${encodeURIComponent(entry.username)}`} size="sm" variant="ghost">View profile</ButtonLink> : null}
          </>
        ) : null}
        <RelationshipActions entry={entry} />
        {entry.relationship === "BLOCKED" ? (
          <form
            action={async () => {
              "use server";
              await unblockUserAction(entry.id);
            }}
          >
            <PendingSubmitButton
              pendingLabel="Unblocking..."
              size="sm"
              type="submit"
            >
              Unblock
            </PendingSubmitButton>
          </form>
        ) : (
          <>
            <form
              action={async () => {
                "use server";
                await blockUserAction(entry.id);
              }}
            >
              <PendingSubmitButton
                pendingLabel="Blocking..."
                size="sm"
                type="submit"
                variant="outline"
              >
                <ShieldBan aria-hidden className="mr-1.5 shrink-0" size={14} />
                {CONNECTION_COPY.block}
              </PendingSubmitButton>
            </form>
            <ButtonLink
              className="min-w-0"
              href={`/app/reports/new?targetType=USER&targetId=${encodeURIComponent(entry.id)}`}
              size="sm"
              variant="ghost"
            >
              <Flag aria-hidden className="mr-1.5 shrink-0" size={14} />
              {CONNECTION_COPY.report}
            </ButtonLink>
          </>
        )}
      </div>
    </Card>
  );
}

function RelationshipActions({ entry }: { entry: NetworkEntry }) {
  if (entry.relationship === "BLOCKED") return null;
  if (entry.relationship === "CONNECTED" && entry.connectionId) {
    return (
      <>
        <span className="inline-flex min-h-9 max-w-full items-center rounded-[var(--px-radius-sm)] bg-green-50 px-3 text-xs font-black text-green-800">
          {getConnectedLabel(entry.isPartner)}
        </span>
        {entry.canMessage ? (
          <form
            action={async () => {
              "use server";
              await startConversationAction(entry.id);
            }}
          >
            <PendingSubmitButton
              pendingLabel="Opening conversation..."
              size="sm"
              type="submit"
            >
              <MessageCircle aria-hidden className="mr-1.5 shrink-0" size={14} />
              {CONNECTION_COPY.message}
            </PendingSubmitButton>
          </form>
        ) : null}
        <form
          action={async () => {
            "use server";
            await disconnectAction(entry.connectionId!);
          }}
        >
          <PendingSubmitButton
            pendingLabel="Removing..."
            size="sm"
            type="submit"
            variant="secondary"
          >
            {CONNECTION_COPY.remove}
          </PendingSubmitButton>
        </form>
      </>
    );
  }

  if (entry.relationship === "PENDING_INCOMING" && entry.connectionId) {
    return (
      <>
        <form
          action={async () => {
            "use server";
            await acceptConnectionAction(entry.connectionId!);
          }}
        >
          <PendingSubmitButton
            pendingLabel="Accepting..."
            size="sm"
            type="submit"
          >
            {CONNECTION_COPY.accept}
          </PendingSubmitButton>
        </form>
        <form
          action={async () => {
            "use server";
            await rejectConnectionAction(entry.connectionId!);
          }}
        >
          <PendingSubmitButton
            pendingLabel="Declining..."
            size="sm"
            type="submit"
            variant="secondary"
          >
            {CONNECTION_COPY.decline}
          </PendingSubmitButton>
        </form>
      </>
    );
  }

  if (entry.relationship === "PENDING_OUTGOING" && entry.connectionId) {
    return (
      <>
        <span className="inline-flex min-h-9 max-w-full items-center rounded-[var(--px-radius-sm)] bg-[color:var(--px-primary-soft)] px-3 text-xs font-black text-[color:var(--px-primary)]">
          {CONNECTION_COPY.requestSent}
        </span>
        <form
          action={async () => {
            "use server";
            await cancelConnectionRequestAction(entry.connectionId!);
          }}
        >
          <PendingSubmitButton
            pendingLabel="Removing..."
            size="sm"
            type="submit"
            variant="secondary"
          >
            {CONNECTION_COPY.remove}
          </PendingSubmitButton>
        </form>
      </>
    );
  }

  if (!entry.canRequest) return null;

  return (
    <form
      action={async () => {
        "use server";
        await requestConnectionAction(entry.id);
      }}
    >
      <PendingSubmitButton
        pendingLabel="Sending request..."
        size="sm"
        type="submit"
      >
        <UserRoundPlus aria-hidden className="mr-1.5 shrink-0" size={14} />
        {CONNECTION_COPY.connect}
      </PendingSubmitButton>
    </form>
  );
}

function Avatar({ entry }: { entry: NetworkEntry }) {
  const initials = entry.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-[color:var(--px-primary)] font-black text-white">
      {entry.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt={`${entry.name} profile image`}
          className="h-full w-full object-cover"
          src={entry.imageUrl}
        />
      ) : (
        initials
      )}
    </div>
  );
}
