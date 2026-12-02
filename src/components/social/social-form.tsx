"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { socialPostPath, type SocialFormState } from "@/lib/social/contracts";
export function SocialForm({
  action,
  fields = {},
  label,
  inputLabel,
  initialBody = "",
  maxLength,
  navigateToPost = false,
  deletedPost = false,
  draftKey,
  compact = false,
  inlineComposer = false,
  placeholder,
  onCommitted,
  onPendingChange,
}: {
  action: (state: SocialFormState, data: FormData) => Promise<SocialFormState>;
  fields?: Record<string, string>;
  label: string;
  inputLabel?: string;
  initialBody?: string;
  maxLength?: number;
  navigateToPost?: boolean;
  deletedPost?: boolean;
  draftKey?: string;
  compact?: boolean;
  inlineComposer?: boolean;
  placeholder?: string;
  onCommitted?: () => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [text, setText] = useState(initialBody);
  const [state, submit, pending] = useActionState(async (previous: SocialFormState, data: FormData) => {
    const result = await action(previous, data);
    if (result.status === "success" && !initialBody) {
      setText("");
      if (draftKey) {
        try { window.sessionStorage.removeItem(draftKey); } catch { /* Storage may be disabled. */ }
      }
    }
    if (result.status === "success") onCommitted?.();
    return result;
  }, { status: "idle" });
  const router = useRouter();
  useEffect(() => { onPendingChange?.(pending); }, [pending, onPendingChange]);
  useEffect(() => {
    if (!draftKey) return;
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = window.sessionStorage.getItem(draftKey);
        if (saved) setText(saved.slice(0, maxLength));
      } catch { /* The composer still works without browser storage. */ }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draftKey, maxLength]);
  useEffect(() => {
    if (state.status !== "success" || onCommitted) return;
    if (navigateToPost && state.id) router.push(socialPostPath(state.id));
    else if (deletedPost) router.push("/posts");
    router.refresh();
  }, [state, router, navigateToPost, deletedPost, initialBody, onCommitted]);
  return (
    <form action={submit} className={`grid min-w-0 ${inlineComposer ? "grid-cols-[minmax(0,1fr)_44px] items-end gap-x-2 gap-y-1" : compact ? "gap-2" : "gap-3"}`} aria-busy={pending}>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} name={name} type="hidden" value={value} />
      ))}
      {inputLabel && (
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          <span className={inlineComposer ? "sr-only" : undefined}>{inputLabel}</span>
          <textarea
            className={`w-full min-w-0 border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-3 text-base font-normal leading-6 text-[color:var(--px-text)] outline-none placeholder:text-[color:var(--px-text-muted)] focus:border-[color:var(--px-primary)] focus:ring-2 focus:ring-[color:var(--px-focus)] ${inlineComposer ? "min-h-11 max-h-28 resize-none rounded-3xl py-2 [field-sizing:content]" : `resize-y rounded-xl py-3 ${compact ? "min-h-20" : navigateToPost ? "min-h-48" : "min-h-28"}`}`}
            rows={inlineComposer ? 1 : undefined}
            name="body"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (draftKey) {
                try { window.sessionStorage.setItem(draftKey, e.target.value); } catch { /* Optional local draft. */ }
              }
            }}
            placeholder={placeholder ?? (navigateToPost ? "Share progress, ask a question or start a conversation..." : undefined)}
            maxLength={maxLength}
            required
            disabled={pending}
          />
          
        </label>
      )}
      <div className={inlineComposer ? "flex items-center justify-end" : "flex flex-wrap items-center justify-end gap-2"}>
        {!inlineComposer && inputLabel && maxLength ? <span className="mr-auto text-xs font-normal tabular-nums text-[color:var(--px-text-muted)]">{text.length} / {maxLength} characters</span> : null}
        <Button className={inlineComposer ? "rounded-full p-0" : "gap-2"} size={inlineComposer ? "icon" : "default"} aria-label={inlineComposer ? label : undefined} title={inlineComposer ? label : undefined} variant={label.startsWith("Delete") ? "destructive" : "primary"} disabled={pending || Boolean(inputLabel && !text.trim())} type="submit">
          {pending ? <Loader2 aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : compact && inputLabel ? <Send aria-hidden size={16} /> : null}
          {inlineComposer ? <span className="sr-only">{pending ? "Saving…" : label}</span> : pending ? "Saving…" : label}
        </Button>
      </div>
      {inlineComposer && maxLength && text.length >= maxLength - 100 ? <span className="col-span-2 text-right text-xs tabular-nums text-[color:var(--px-text-muted)]">{text.length} / {maxLength}</span> : null}
      {state.message && (
        <p
          className={`${inlineComposer ? "col-span-2 text-xs" : "text-sm"} ${state.status === "error" ? "text-[color:var(--px-error)]" : "text-[color:var(--px-text-muted)]"}`}
          role={state.status === "error" ? "alert" : "status"}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
