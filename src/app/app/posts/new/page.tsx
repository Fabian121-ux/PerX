import { Avatar } from "@/components/ui/avatar";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { SocialForm } from "@/components/social/social-form";
import { createPostAction } from "@/features/social/actions";
import { POST_MAX_LENGTH } from "@/lib/social/contracts";
export default async function NewPostPage() {
  const user = await requireUser();
  return (
    <main className="mx-auto grid w-full min-w-0 max-w-[640px] gap-4">
      <Link href="/app" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-semibold text-[color:var(--px-primary-ink)]"><ArrowLeft aria-hidden size={18} /> Back to feed</Link>
      <section className="grid gap-4 rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-[color:var(--px-text)]">Create post</h1>
      <div className="flex items-center gap-3">
        <Avatar name={user.name} size={44} />
        <div className="min-w-0"><p className="truncate text-sm font-semibold text-[color:var(--px-text)]">{user.name}</p><p className="text-xs text-[color:var(--px-text-muted)]">Public community update</p></div>
      </div>
      <SocialForm
        action={createPostAction}
        label="Publish post"
        inputLabel="Post text"
        maxLength={POST_MAX_LENGTH}
        draftKey={`ptahx:social-draft:${user.id}`}
        navigateToPost
        variant="post"
      />
      </section>
    </main>
  );
}
