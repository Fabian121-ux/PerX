"use client";

import { Compass } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes } from "react";

export const GuideShortcut = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function GuideShortcut({ className = "", onClick, ...props }, ref) {
  return (
    <button {...props} ref={ref} type="button" onClick={(event) => {
      onClick?.(event);
      if (!event.defaultPrevented) window.dispatchEvent(new Event("ptahx-open-guide"));
    }} className={`flex min-h-11 w-full items-center gap-3 rounded-xl border border-[color:var(--px-border)] px-3 py-2 text-left text-sm font-semibold text-[color:var(--px-text)] hover:bg-[color:var(--px-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${className}`}>
      <Compass aria-hidden size={18} className="shrink-0 text-[color:var(--px-primary-ink)]" />
      Start visual tour
    </button>
  );
});
