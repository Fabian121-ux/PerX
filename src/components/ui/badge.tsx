import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Badge({ children, className, onImage = false }: { children: ReactNode; className?: string; onImage?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold",
        onImage ? "ptahx-image-badge" : "border-[color:var(--px-border)] bg-[color:var(--px-muted)] text-[color:var(--px-text-muted)]",
        className,
      )}
    >
      {children}
    </span>
  );
}
