import Link from "next/link";
import { ArrowLeft, PenLine } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { requireUser } from "@/lib/auth/session";
import { SocialForm } from "@/components/social/social-form";
import { createPostAction } from "@/features/social/actions";
import { POST_MAX_LENGTH } from "@/lib/social/contracts";
export default async function NewPostPage() {
  const user = await requireUser();
  return (
    <main className="mx-auto grid w-full min-w-0 max-w-[640px] gap-4">
      <Link href="/app" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl px-2 text-sm font-semibold text-[color:var(--px-text-muted)] hover:bg-[color:var(--px-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><ArrowLeft aria-hidden size={18} /> Back to feed</Link>
      <section className="grid min-w-0 gap-4 rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-4 sm:p-6">
      <div className="flex items-center gap-2"><PenLine aria-hidden size={21} className="text-[color:var(--px-primary-ink)]" /><h1 className="text-xl font-bold text-[color:var(--px-text)]">Share an update</h1></div>
      <div className="flex items-center gap-3"><Avatar name={user.name} size={40} /><div className="min-w-0"><p className="truncate text-sm font-bold text-[color:var(--px-text)]">{user.name}</p><p className="text-xs text-[color:var(--px-text-muted)]">Community post · public</p></div></div>
      <SocialForm
        action={createPostAction}
        label="Publish post"
        inputLabel="Post text"
        maxLength={POST_MAX_LENGTH}
        draftKey={`ptahx:social-draft:${user.id}`}
        navigateToPost
      />
      <p className="text-xs text-[color:var(--px-text-muted)]">Your draft stays in this browser tab until you publish it.</p>
      </section>
    </main>
  );
}
