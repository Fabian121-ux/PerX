import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading discovery" className="grid min-w-0 gap-5">
      <div className="grid gap-3 border-b border-[color:var(--px-border)] pb-4">
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
      <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="grid min-w-0 gap-3 border-b border-[color:var(--px-border)] pb-4" key={index}>
            <Skeleton className="h-11 w-36 max-w-full" />
            <Skeleton className="aspect-video w-full" />
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
