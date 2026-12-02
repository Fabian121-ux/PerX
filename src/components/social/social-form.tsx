"use client";
import { useActionState, useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { useRouter } from "next/navigation";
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
  variant = "default",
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
  variant?: "default" | "post" | "comment";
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
    return result;
  }, { status: "idle" });
  const router = useRouter();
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
    if (state.status !== "success") return;
    if (navigateToPost && state.id) router.push(socialPostPath(state.id));
    else if (deletedPost) router.push("/posts");
    else router.refresh();
  }, [state, router, navigateToPost, deletedPost, initialBody]);
  return (
    <form action={submit} aria-busy={pending} className={`grid min-w-0 ${variant === "comment" ? "gap-1.5" : "gap-3"}`}>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} name={name} type="hidden" value={value} />
      ))}
      {inputLabel && (
        <label className="grid min-w-0 gap-2 text-sm font-semibold">
          <span className={variant === "default" ? undefined : "sr-only"}>{inputLabel}</span>
          <textarea
            className={`w-full min-w-0 rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-3 text-base text-[color:var(--px-text)] placeholder:text-[color:var(--px-text-muted)] focus:border-[color:var(--px-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--px-focus)] disabled:opacity-70 ${variant === "comment" ? "min-h-16 max-h-48 [field-sizing:content] resize-y" : variant === "post" ? "min-h-48 [field-sizing:content] resize-y" : "min-h-28 resize-y"}`}
            name="body"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (draftKey) {
                try { window.sessionStorage.setItem(draftKey, e.target.value); } catch { /* Optional local draft. */ }
              }
            }}
            placeholder={variant === "comment" ? "Write a comment…" : navigateToPost ? "Share progress, ask a question or start a conversation..." : undefined}
            maxLength={maxLength}
            required
            disabled={pending}
          />
          {maxLength ? <span className="text-right text-xs font-normal text-[color:var(--px-text-muted)]">{text.length} / {maxLength} characters</span> : null}
        </label>
      )}
      <Button className={variant === "comment" ? "ml-auto min-h-11 w-fit" : variant === "post" ? "min-h-11 w-full sm:ml-auto sm:w-fit" : "w-fit"} disabled={pending || Boolean(inputLabel && !text.trim())} type="submit">
        {pending ? <Loader2 aria-hidden size={16} className="mr-2 animate-spin motion-reduce:animate-none" /> : variant === "comment" ? <Send aria-hidden size={16} className="mr-2" /> : null}
        {pending ? (variant === "post" ? "Publishing…" : variant === "comment" ? "Posting…" : "Saving…") : label}
      </Button>
      {state.message && (
        <p
          className={`text-sm ${state.status === "error" ? "text-[color:var(--px-error)]" : "text-[color:var(--px-text-muted)]"}`}
          role={state.status === "error" ? "alert" : "status"}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
