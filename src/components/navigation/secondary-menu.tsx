"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Menu, X } from "lucide-react";
import Link from "next/link";

import { GuideShortcut } from "@/components/onboarding/guide-shortcut";
import { AppearanceSelector } from "@/components/settings/appearance-selector";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { usePathname } from "next/navigation";
import type { ReactElement } from "react";

import type { CurrentUser } from "@/lib/auth/session";
import type { UnreadCounts } from "@/lib/data/unread-counts";
import {
  canAccessFeature,
  getFeatureById,
  secondaryNavigation,
} from "@/lib/navigation/feature-registry";
import {
  isNavigationItemActive,
  shouldShowNavigationDot,
} from "@/lib/navigation/navigation-state";

export function SecondaryMenu({
  children,
  unreadCounts,
  user,
}: {
  children?: ReactElement;
  unreadCounts: UnreadCounts;
  user: CurrentUser;
}) {
  const pathname = usePathname();

  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        {children ?? (
          <button
            aria-label="Open secondary menu"
            className="grid h-11 w-11 place-items-center rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] text-[color:var(--px-text)] transition hover:bg-[color:var(--px-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
            type="button"
          >
            <Menu aria-hidden size={22} />
          </button>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-[color:var(--px-overlay)] backdrop-blur-[2px] lg:hidden" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-[71] flex h-dvh w-[min(22rem,calc(100vw-2rem))] flex-col border-l border-[color:var(--px-border)] bg-[color:var(--px-surface)] shadow-[var(--px-shadow-strong)] focus:outline-none lg:hidden">
          <div className="flex min-h-16 items-center justify-between border-b border-[color:var(--px-border)] px-4">
            <div>
              <Dialog.Title className="font-black text-[color:var(--px-text)]">
                More from PtahX
              </Dialog.Title>
              <Dialog.Description className="sr-only">
                Account, news, support, and settings links
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                aria-label="Close secondary menu"
                className="grid h-11 w-11 place-items-center rounded-full text-[color:var(--px-text-muted)] transition hover:bg-[color:var(--px-surface-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
                type="button"
              >
                <X aria-hidden size={20} />
              </button>
            </Dialog.Close>
          </div>

          <div className="border-b border-[color:var(--px-border)] px-4 py-4">
            <p className="truncate text-sm font-black text-[color:var(--px-text)]">
              {user.name}
            </p>
            <p className="mt-0.5 truncate text-xs text-[color:var(--px-text-muted)]">
              {user.email}
            </p>
          </div>

          <nav
            aria-label="Secondary navigation"
            className="min-h-0 flex-1 overflow-y-auto px-3 py-4"
          >
            <section aria-label="Work and business" className="mb-4">
              <h3 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--px-text-muted)]">Work and business</h3>
              <div className="grid grid-cols-2 gap-2">
                {(["trader", "proposals", "deals", "reviews", "wallet", "escrow"] as const).map((id) => getFeatureById(id)).filter((feature) => canAccessFeature(feature, user.roles)).map((feature) => {
                  const Icon = feature.icon;
                  return <Dialog.Close asChild key={feature.id}><Link href={feature.href} className="flex min-h-14 min-w-0 flex-col justify-center gap-1 rounded-xl border border-[color:var(--px-border)] px-3 py-2 text-xs font-semibold leading-4 text-[color:var(--px-text)] hover:bg-[color:var(--px-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><Icon aria-hidden size={17} className="text-[color:var(--px-primary-ink)]" />{feature.label}</Link></Dialog.Close>;
                })}
              </div>
            </section>
            <h3 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--px-text-muted)]">Account and support</h3>
            <div className="grid gap-1">
              {secondaryNavigation.map((item) => {
                const feature = getFeatureById(item.featureId);
                const Icon = feature.icon;
                const active = isNavigationItemActive(pathname, feature.href, {
                  aliases: feature.activePaths,
                  exact: feature.exact,
                });
                const showUnreadNews =
                  item.featureId === "news" &&
                  shouldShowNavigationDot(unreadCounts.unreadNews);

                return (
                  <Dialog.Close asChild key={item.featureId}>
                    <Link
                      aria-current={active ? "page" : undefined}
                      aria-label={
                        showUnreadNews ? `${item.label}, unread` : item.label
                      }
                      className={`flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] ${
                        active
                          ? "bg-[color:var(--px-primary-soft)] text-[color:var(--px-primary)]"
                          : "text-[color:var(--px-text)] hover:bg-[color:var(--px-surface-soft)]"
                      }`}
                      href={feature.href}
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[color:var(--px-muted)] text-[color:var(--px-text-muted)]">
                        <Icon aria-hidden size={18} />
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {item.label}
                      </span>
                      {showUnreadNews ? (
                        <span
                          aria-hidden
                          className="h-2.5 w-2.5 rounded-full bg-[color:var(--px-warning)] ring-2 ring-[color:var(--px-surface)]"
                        />
                      ) : null}
                    </Link>
                  </Dialog.Close>
                );
              })}
            </div>
            <div className="mt-4 rounded-xl border border-[color:var(--px-border)] p-3">
              <AppearanceSelector />
              <Dialog.Close asChild><GuideShortcut className="mt-3" /></Dialog.Close>
            </div>
          </nav>

          {/*
            The account menu that carries Sign out on desktop lives in a
            `hidden lg:flex` container, so before this the mobile shell had no
            sign-out control at all. Uses the same shared button, and therefore
            the same server-authoritative action, as every other surface.
          */}
          <div className="border-t border-[color:var(--px-border)] px-4 pt-3">
            <SignOutButton className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)] disabled:opacity-70 dark:hover:bg-red-950/30" />
          </div>

          <div className="border-t border-[color:var(--px-border)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 text-xs leading-5 text-[color:var(--px-text-muted)]">
            Primary destinations stay in the bottom navigation.
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
