import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";

import { Card } from "@/components/ui/card";

export function AppSection({
  actions,
  children,
  description,
  title,
}: {
  actions?: ReactNode;
  children: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <div className="grid gap-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-[color:var(--px-text)] sm:text-3xl">{title}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[color:var(--px-text-muted)]">{description}</p>
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}

export function MetricGrid({ items }: { items: { label: string; value: string | number; detail: string }[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <Card className="relative overflow-hidden" key={item.label}>
          <div
            aria-hidden
            className="pointer-events-none absolute right-0 top-0 h-20 w-20 rounded-bl-[32px] bg-[color:var(--px-primary-soft)] opacity-80"
          />
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-[color:var(--px-text-muted)]">{item.label}</p>
            <span className="ptahx-soft-tile grid h-8 w-8 place-items-center rounded-[var(--px-radius-sm)]">
              <ArrowUpRight aria-hidden size={16} />
            </span>
          </div>
          <p className="mt-4 text-3xl font-black text-[color:var(--px-text)]">{item.value}</p>
          <p className="mt-2 text-xs leading-5 text-[color:var(--px-text-muted)]">{item.detail}</p>
        </Card>
      ))}
    </div>
  );
}
