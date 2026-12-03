"use client";

import Link from "next/link";
import { ChevronDown, Search, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";

export type AdminNavigationLink = { href: string; label: string };
export type AdminNavigationGroup = { title: string; links: AdminNavigationLink[] };

export function isActivePath(pathname: string | null, href: string) {
  if (!pathname) return false;
  return href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function filterAdminNavigation(groups: AdminNavigationGroup[], query: string) {
  const term = query.trim().toLowerCase();
  return groups.map((group) => ({
    ...group,
    links: group.title.toLowerCase().includes(term) ? group.links : group.links.filter((link) => link.label.toLowerCase().includes(term)),
  })).filter((group) => group.links.length > 0);
}

function NavigationLinks({ groups, pathname, query, onNavigate }: {
  groups: AdminNavigationGroup[];
  pathname: string | null;
  query: string;
  onNavigate?: () => void;
}) {
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const visible = filterAdminNavigation(groups, query);
  return (
    <div className="grid gap-2">
      {visible.map((group) => {
        const activeGroup = group.links.some((link) => isActivePath(pathname, link.href));
        const expanded = !!query.trim() || (overrides[group.title] ?? (activeGroup || group.title === "Overview"));
        return (
          <section aria-label={group.title} key={group.title} className="rounded-xl border border-white/10">
            <button type="button" aria-expanded={expanded} disabled={!!query.trim()} onClick={() => setOverrides((old) => ({ ...old, [group.title]: !expanded }))} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-xs font-bold text-slate-200 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">
              <span>{group.title} <span className="ml-1 font-normal text-slate-400">{group.links.length}</span></span>
              <ChevronDown aria-hidden size={16} className={expanded ? "rotate-180 motion-safe:transition-transform" : "motion-safe:transition-transform"} />
            </button>
            {expanded ? <div className="grid gap-1 px-1 pb-1">{group.links.map((link) => {
              const active = isActivePath(pathname, link.href);
              return <Link aria-current={active ? "page" : undefined} className={`flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${active ? "border-amber-300/30 bg-amber-400/15 text-amber-100" : "border-transparent text-slate-300 hover:bg-white/10 hover:text-white"}`} href={link.href} key={link.href} onClick={onNavigate}>{link.label}</Link>;
            })}</div> : null}
          </section>
        );
      })}
      {!visible.length ? <p role="status" className="px-2 py-3 text-sm text-slate-400">No matching admin sections.</p> : null}
    </div>
  );
}

function SearchNavigation({ query, onChange }: { query: string; onChange: (value: string) => void }) {
  return <div className="relative mb-3">
    <Search aria-hidden size={16} className="pointer-events-none absolute left-3 top-3.5 text-slate-400" />
    <input aria-label="Search admin sections" type="search" placeholder="Find a section" value={query} onChange={(event) => onChange(event.target.value)} className="h-11 w-full rounded-xl border border-white/15 bg-slate-950 pl-9 pr-9 text-sm text-white placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300" />
    {query ? <button type="button" aria-label="Clear admin search" onClick={() => onChange("")} className="absolute right-0 top-0 grid size-11 place-items-center text-slate-300"><X aria-hidden size={16} /></button> : null}
  </div>;
}

export function AdminNavigation({ groups }: { groups: AdminNavigationGroup[] }) {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const mobile = useRef<HTMLDetailsElement>(null);
  const current = groups.flatMap((group) => group.links).filter((link) => isActivePath(pathname, link.href)).sort((a,b) => b.href.length - a.href.length)[0];
  const navigate = () => {
    if (mobile.current) mobile.current.open = false;
    setQuery("");
  };
  if (!groups.some((group) => group.links.length > 0)) return null;
  return <>
    <aside className="sticky top-20 hidden max-h-[calc(100dvh-6rem)] self-start overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-[#191919] p-3 lg:block">
      <nav aria-label="Admin navigation">
        <SearchNavigation query={query} onChange={setQuery} />
        <NavigationLinks key={pathname ?? ""} groups={groups} pathname={pathname} query={query} onNavigate={navigate} />
      </nav>
    </aside>
    <details ref={mobile} className="group rounded-2xl border border-white/10 bg-[#191919] p-3 lg:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-2 text-sm font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-amber-300 [&::-webkit-details-marker]:hidden">
        <span>Admin menu <span className="block text-xs font-normal text-slate-400">{current?.label ?? "Choose a section"}</span></span>
        <ChevronDown aria-hidden size={18} className="group-open:rotate-180 motion-safe:transition-transform" />
      </summary>
      <nav aria-label="Admin navigation" className="mt-3 max-h-[60dvh] overflow-y-auto overscroll-contain border-t border-white/10 pt-3">
        <SearchNavigation query={query} onChange={setQuery} />
        <NavigationLinks key={pathname ?? ""} groups={groups} pathname={pathname} query={query} onNavigate={navigate} />
      </nav>
    </details>
  </>;
}
