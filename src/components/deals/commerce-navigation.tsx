import Link from "next/link";
import { ArrowLeftRight, BriefcaseBusiness, Inbox, Send } from "lucide-react";

const destinations = [
  { href: "/app/proposals/sent", label: "Sent proposals", Icon: Send },
  { href: "/app/proposals/received", label: "Received proposals", Icon: Inbox },
  { href: "/app/deals", label: "My agreements", Icon: BriefcaseBusiness },
] as const;

export function CommerceNavigation({ active }: { active: typeof destinations[number]["href"] }) {
  return (
    <nav aria-label="Agreement workflow" className="rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-2">
      <div className="mb-2 flex items-center gap-2 px-2 text-xs font-semibold text-[color:var(--px-text-muted)]">
        <ArrowLeftRight aria-hidden size={14} /> Proposals & agreements
      </div>
      <div className="grid grid-cols-3 gap-1">
        {destinations.map(({ href, label, Icon }) => (
          <Link key={href} href={href} aria-current={active === href ? "page" : undefined}
            className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center text-xs font-semibold leading-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] sm:flex-row sm:gap-2 sm:text-sm ${active === href ? "bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]" : "text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-surface-soft)]"}`}>
            <Icon aria-hidden size={17} className="shrink-0" />{label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
