"use client";

import { BookOpen } from "lucide-react";

export function GuideShortcut() {
  return (
    <button
      className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-3 py-2 text-left text-sm font-semibold text-[color:var(--px-text)] hover:bg-[color:var(--px-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
      onClick={() => window.dispatchEvent(new Event("ptahx-open-guide"))}
      type="button"
    >
      <BookOpen aria-hidden size={18} className="shrink-0 text-[color:var(--px-primary-ink)]" />
      Getting started guide
    </button>
  );
}
