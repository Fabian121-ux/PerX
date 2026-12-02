import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { createOptions } from "@/lib/navigation/create-options";
import { requireUser } from "@/lib/auth/session";

export default async function CreateHub() {
  await requireUser();
  return (
    <main className="mx-auto w-full max-w-[640px] pb-12">
      <header className="mb-5 px-1 py-2 text-[color:var(--px-text)]">
        <p className="text-xs font-semibold text-[color:var(--px-text-muted)]">Create on PtahX</p>
        <h1 className="mt-1 text-2xl font-bold">What would you like to share?</h1>
        <p className="mt-2 text-sm leading-6 text-[color:var(--px-text-muted)]">Post an update or create an opportunity for others to discover.</p>
      </header>
      <div className="grid gap-3">
        {createOptions.map((option) => {
          const Icon = option.icon;
          return (
            <Link key={option.href} href={option.href} className="flex min-h-20 items-center gap-3 rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-3.5 text-[color:var(--px-text)] transition hover:border-[color:var(--px-primary)] hover:bg-[color:var(--px-primary-soft)] active:bg-[color:var(--px-primary-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary)]"><Icon aria-hidden size={22} /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-black">{option.label}</span>
                <span className="mt-1 block text-sm text-[color:var(--px-text-muted)]">{option.description}</span>
              </span>
              <ChevronRight aria-hidden size={18} className="shrink-0 text-[color:var(--px-text-muted)]" />
            </Link>
          );
        })}
      </div>
      <p className="mt-4 text-sm text-[color:var(--px-text-muted)]">All members can post community updates. Business listings may require trader access.</p>
    </main>
  );
}
