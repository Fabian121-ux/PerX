import Link from "next/link";
import { ArrowLeftRight, BriefcaseBusiness, ClipboardCheck, Compass, MessageSquareText, Star } from "lucide-react";

const destinations = [
  { id: "discover", label: "Discover", href: "/app/discover", icon: Compass },
  { id: "sent", label: "Sent", href: "/app/proposals/sent", icon: ArrowLeftRight },
  { id: "received", label: "Received", href: "/app/proposals/received", icon: MessageSquareText },
  { id: "deals", label: "Agreements", href: "/app/deals", icon: BriefcaseBusiness },
  { id: "reviews", label: "Reviews", href: "/app/reviews", icon: Star },
] as const;

export type WorkStage = (typeof destinations)[number]["id"];

export function WorkNavigation({ current, flat = false }: { current: WorkStage; flat?: boolean }) {
  return (
    <nav aria-label="Workspaces" className={flat ? "min-w-0 max-w-full border-b border-[color:var(--px-border)] pb-2" : "min-w-0 rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-2"}>
      <div className={flat ? "sr-only" : "flex items-center gap-2 px-2 pb-2 text-xs font-semibold text-[color:var(--px-text-muted)]"}>
        <ClipboardCheck aria-hidden size={16} /> Your work
      </div>
      <div className={flat ? "dashboard-scroll flex min-w-0 max-w-full gap-1 overflow-x-auto p-1 sm:flex-wrap" : "grid grid-cols-2 gap-1 sm:flex sm:flex-wrap"}>
        {destinations.map(({ id, label, href, icon: Icon }) => (
          <Link key={id} href={href} prefetch={flat ? false : undefined} aria-current={current === id ? "page" : undefined} className={`flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl px-2 py-2 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${flat ? "flex-none whitespace-nowrap" : "flex-1"} ${current === id ? "bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]" : "text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-hover)] hover:text-[color:var(--px-text)]"}`}>
            <Icon aria-hidden size={17} className="shrink-0" /><span>{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function agreementNextStep(status: string, role?: string) {
  const participantRole = role?.toLowerCase();
  if (status === "IN_PROGRESS") return ["provider", "seller", "freelancer"].includes(participantRole ?? "")
    ? { label: "Submit delivery", route: "/deliveries", detail: "Review your milestones and submit the agreed work." }
    : { label: "View milestones", route: "/milestones", detail: "Track the work in progress and its next milestone." };
  if (status === "SUBMITTED") return ["client", "buyer"].includes(participantRole ?? "")
    ? { label: "Review delivery", route: "/deliveries", detail: "Submitted work is waiting for your review." }
    : { label: "View delivery", route: "/deliveries", detail: "Your submitted work is awaiting review." };
  if (status === "APPROVED" || status === "RELEASED") return { label: "View agreement", route: "", detail: "Work approval is recorded. Eligible feedback is available in the agreement." };
  if (status === "DISPUTED") return { label: "View agreement", route: "", detail: "This agreement requires resolution. Contact the Service Center for help." };
  return { label: "View agreement", route: "", detail: "Review the current terms and available actions." };
}
