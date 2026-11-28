"use client";

import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const options = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

const subscribe = () => () => {};

export function AppearanceSelector() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);

  return (
    <section aria-label="Appearance" className="min-w-0">
      <h2 className="font-semibold text-[color:var(--px-text)]">Appearance</h2>
      <p className="mt-1 text-sm text-[color:var(--px-text-muted)]">
        Choose light or dark mode, or follow your device.
      </p>
      <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Color theme">
        {options.map(({ value, label, icon: Icon }) => {
          const selected = mounted && theme === value;
          return (
            <button
              key={value}
              type="button"
              disabled={!mounted}
              aria-pressed={selected}
              onClick={() => setTheme(value)}
              className={`relative flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${selected
                ? "border-[color:var(--px-primary)] bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]"
                : "border-[color:var(--px-border)] bg-[color:var(--px-surface)] text-[color:var(--px-text)] hover:bg-[color:var(--px-hover)]"}`}
            >
              <Icon aria-hidden size={19} />
              {label}
              {selected && <Check aria-hidden size={12} className="absolute right-1 top-1" />}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-[color:var(--px-text-muted)]">Saved on this browser.</p>
    </section>
  );
}
