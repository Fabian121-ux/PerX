"use client";

import { Bookmark } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useToast } from "@/components/ui/feedback-provider";
import { setOpportunityBookmarkAction } from "@/features/opportunities/actions";

type Props = {
  initialSaved: boolean;
  opportunityId: string;
  viewerId: string;
  onSaved?: (saved: boolean) => void;
  iconOnly?: boolean;
  itemLabel?: string;
};

export function FeedSaveButton(props: Props) {
  return <BookmarkControl key={JSON.stringify([props.viewerId, props.opportunityId])} {...props} />;
}

function BookmarkControl({ initialSaved, opportunityId, viewerId, onSaved, iconOnly = false, itemLabel }: Props) {
  const [overlay, setOverlay] = useState<{ saved: boolean; base: boolean; pending: boolean } | null>(null);
  const latest = useRef(initialSaved);
  useEffect(() => { latest.current = initialSaved; }, [initialSaved]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const flight = useRef<{ desired: boolean; confirmed: boolean } | null>(null);
  const toast = useToast();
  const saved = overlay && (overlay.pending || overlay.base === initialSaved) ? overlay.saved : initialSaved;

  function toggle() {
    const active = flight.current;
    const current = active ? active.desired : saved;
    const desired = !current;
    setOverlay({ saved: desired, base: initialSaved, pending: true });
    if (active) {
      active.desired = desired;
      return;
    }
    const task = { desired, confirmed: current };
    flight.current = task;
    void sync(task);
  }

  async function sync(task: { desired: boolean; confirmed: boolean }) {
    try {
      while (mounted.current && task.desired !== task.confirmed) {
        const target = task.desired;
        const result = await setOpportunityBookmarkAction(opportunityId, target, viewerId);
        if (!mounted.current) return;
        if (!result.success) {
          setOverlay({ saved: task.confirmed, base: latest.current, pending: false });
          toast({ title: "Could not update saved items", description: result.error || "Try again.", tone: "error" });
          return;
        }
        task.confirmed = target;
        onSaved?.(target);
      }
      if (mounted.current) {
        setOverlay({ saved: task.confirmed, base: latest.current, pending: false });
        toast({ title: task.confirmed ? "Saved for later" : "Removed from saved items", tone: "success" });
      }
    } catch {
      if (mounted.current) {
        setOverlay({ saved: task.confirmed, base: latest.current, pending: false });
        toast({ title: "Could not update saved items", description: "Saving is temporarily unavailable.", tone: "error" });
      }
    } finally {
      flight.current = null;
    }
  }

  return (
    <button
      aria-label={itemLabel ? (saved ? `Remove ${itemLabel} from saved items` : `Save ${itemLabel}`) : saved ? "Remove from saved items" : "Save opportunity"}
      aria-pressed={saved}
      className={`inline-flex min-h-11 items-center justify-center text-sm font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${iconOnly ? "h-11 w-11 shrink-0 rounded-full border border-[color:var(--px-border)] shadow-sm bg-[color:var(--px-surface)]" : "gap-2 rounded-xl px-3"} ${saved ? "bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary-ink)]" : "text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] hover:text-[color:var(--px-text)]"}`}
      onClick={toggle}
      type="button"
    >
      <Bookmark aria-hidden fill={saved ? "currentColor" : "none"} size={18} />
      {!iconOnly ? (saved ? "Saved" : "Save") : null}
    </button>
  );
}
