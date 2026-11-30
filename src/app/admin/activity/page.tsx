import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { AdminSection } from "@/components/admin-section";
import { requireCapabilityOrNotFound } from "@/lib/auth/session";
import { Card } from "@/components/ui/card";
import { getPrisma } from "@/lib/db/prisma";
import { hasCapability, type Capability } from "@/lib/permissions/capabilities";

export const dynamic = "force-dynamic";

type ActivityMetric = {
  label: string;
  detail: string;
  href: string;
  capability: Capability;
  read: () => Promise<number>;
};

export default async function AdminActivityPage() {
  const admin = await requireCapabilityOrNotFound("admin:access");
  const since = new Date();
  since.setTime(since.getTime() - 7 * 24 * 60 * 60_000);
  const metrics: ActivityMetric[] = [
    {
      label: "New accounts", detail: "Accounts registered in the last 7 days",
      href: "/admin/users", capability: "users:read",
      read: () => getPrisma().user.count({ where: { createdAt: { gte: since } } }),
    },
    {
      label: "Automatic trader approvals", detail: "Successful automated decisions in the last 7 days",
      href: "/admin/trader-applications", capability: "users:manage",
      read: () => getPrisma().auditLog.count({ where: { entityType: "user", action: "system.trader_application.approved", createdAt: { gte: since } } }),
    },
    {
      label: "Applications needing changes", detail: "Applications currently requiring updated answers",
      href: "/admin/trader-applications", capability: "users:manage",
      read: () => getPrisma().traderApplication.count({ where: { status: "NEEDS_CHANGES" } }),
    },
    {
      label: "Legacy pending applications", detail: "Applications still awaiting activation or exception handling",
      href: "/admin/trader-applications", capability: "users:manage",
      read: () => getPrisma().traderApplication.count({ where: { status: "PENDING_REVIEW" } }),
    },
  ];

  const visible = metrics.filter((item) => hasCapability(admin.roles, item.capability));
  // Independently isolate each metric: a missing table or unavailable data
  // source must not break the other operational cards or the admin shell.
  const results = await Promise.all(visible.map(async (item) => {
    try {
      return { ...item, count: await item.read() };
    } catch (error) {
      unstable_rethrow(error);
      console.error("[ptahx:admin-activity]", { metric: item.label, route: "/admin/activity" });
      return { ...item, count: null };
    }
  }));

  return (
    <AdminSection description="Live operational counts and trader-activation pipeline status. Counts reflect the stated period or current state." title="Platform activity">
      <div className="grid gap-3 sm:grid-cols-2">
        {results.map((item) => (
          <Link key={item.label} href={item.href} className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300">
            <Card className="h-full border-white/10 bg-slate-900/80">
              <p className="text-sm font-semibold text-slate-200">{item.label}</p>
              <p className="mt-2 text-xs text-slate-400">{item.detail}</p>
              <p className="mt-4 text-3xl font-black text-white">
                {item.count === null ? "Unavailable" : item.count.toLocaleString()}
              </p>
              <p className="mt-2 text-xs font-semibold text-cyan-200">Open workspace</p>
            </Card>
          </Link>
        ))}
      </div>
      {results.length === 0 ? <Card><p className="text-sm text-slate-300">No activity metrics are available for your current permissions.</p></Card> : null}
    </AdminSection>
  );
}
