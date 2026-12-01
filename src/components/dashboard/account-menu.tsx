"use client";

import { useTourNavigationMenu } from "@/components/onboarding/use-tour-navigation-menu";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Compass, UserRound, Settings, LogOut, Sun, Moon, Monitor, ChevronRight, ChevronDown } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRef } from "react";
import { useTheme } from "next-themes";
import { SignOutButton } from "@/components/auth/sign-out-button";
import type { CurrentUser } from "@/lib/auth/session";

interface AccountMenuProps {
  user: CurrentUser;
  previewMode?: boolean;
}

export function AccountMenu({ user, previewMode = false }: AccountMenuProps) {
  const { theme, setTheme } = useTheme();
  const tourTriggerRef = useRef<HTMLButtonElement>(null);
  const { open: menuOpen, tourOpen, onOpenChange: changeMenuOpen } = useTourNavigationMenu(tourTriggerRef);
  
  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2)
      .toUpperCase();

  const getUsernameInitial = (username: string) =>
    username ? username.charAt(0).toUpperCase() : "";
  

  const profileHref = previewMode ? "/preview/profile" : "/app/profile";

  return (
    <div className="flex items-center gap-1">
      <Link
        aria-label="View your profile"
        className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[color:var(--px-primary)] font-bold text-white ring-2 ring-[color:var(--px-surface)] transition-shadow hover:ring-[color:var(--px-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
        href={profileHref}
      >
        {user.imageUrl ? (
          <Image
            alt={user.name}
            className="h-full w-full object-cover"
            height={40}
            sizes="80px"
            src={user.imageUrl}
            width={40}
          />
        ) : user.name ? (
          getInitials(user.name)
        ) : user.username ? (
          getUsernameInitial(user.username)
        ) : (
          <UserRound size={20} />
        )}
      </Link>
      <DropdownMenu.Root open={menuOpen} onOpenChange={changeMenuOpen} modal={!tourOpen}>
        <DropdownMenu.Trigger asChild ref={tourTriggerRef}>
          <button
            aria-label="Open account menu"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[color:var(--px-text-muted)] transition hover:bg-[color:var(--px-surface-soft)] hover:text-[color:var(--px-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"
            type="button"
          >
            <ChevronDown aria-hidden size={16} />
          </button>
        </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          data-tour-menu="account"
          onInteractOutside={(event) => { if (tourOpen) event.preventDefault(); }}
          onCloseAutoFocus={(event) => { if (tourOpen) event.preventDefault(); }}
          className="z-[100] w-64 rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-1 shadow-lg animate-in fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2"
          sideOffset={8}
          align="end"
        >
          <div className="flex flex-col px-3 py-2">
            <span className="text-sm font-bold text-[color:var(--px-text)]">{user.name}</span>
            <span className="text-xs text-[color:var(--px-text-muted)] truncate">{user.email}</span>
            {previewMode && (
              <span className="mt-1 w-max rounded-full bg-[color:var(--px-primary-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--px-primary)] ring-1 ring-[color:var(--px-primary)]/35">
                Preview Mode
              </span>
            )}
          </div>
          
          <DropdownMenu.Separator className="my-1 h-px bg-[color:var(--px-border)]" />
          
          <DropdownMenu.Item asChild>
            <Link href={profileHref} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[color:var(--px-text)] outline-none transition-colors hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]">
              <UserRound size={16} className="text-[color:var(--px-text-muted)]" />
              View profile
            </Link>
          </DropdownMenu.Item>

          <DropdownMenu.Item asChild>
            <Link href={previewMode ? "/preview/settings" : "/app/settings"} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[color:var(--px-text)] outline-none transition-colors hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]">
              <Settings size={16} className="text-[color:var(--px-text-muted)]" />
              Settings
            </Link>
          </DropdownMenu.Item>
          
          {!previewMode && <DropdownMenu.Item onSelect={() => window.dispatchEvent(new Event("ptahx-open-guide"))} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[color:var(--px-text)] outline-none hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]"><Compass aria-hidden size={16} />Start visual tour</DropdownMenu.Item>}
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[color:var(--px-text)] outline-none transition-colors hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)] data-[state=open]:bg-[color:var(--px-muted)]">
              <Sun size={16} className="text-[color:var(--px-text-muted)] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon size={16} className="absolute text-[color:var(--px-text-muted)] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
              Theme
              <ChevronRight size={16} className="ml-auto text-[color:var(--px-text-muted)]" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
              <DropdownMenu.SubContent 
                className="z-[101] min-w-[120px] rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-1 shadow-lg animate-in fade-in-0 zoom-in-95"
                sideOffset={4}
              >
                <DropdownMenu.Item 
                  onClick={() => setTheme("light")}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[color:var(--px-text)] outline-none hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]"
                >
                  <Sun size={14} className={theme === "light" ? "text-[color:var(--px-primary)]" : "text-[color:var(--px-text-muted)]"} />
                  <span className={theme === "light" ? "font-bold text-[color:var(--px-primary)]" : ""}>Light</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item 
                  onClick={() => setTheme("dark")}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[color:var(--px-text)] outline-none hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]"
                >
                  <Moon size={14} className={theme === "dark" ? "text-[color:var(--px-primary)]" : "text-[color:var(--px-text-muted)]"} />
                  <span className={theme === "dark" ? "font-bold text-[color:var(--px-primary)]" : ""}>Dark</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item 
                  onClick={() => setTheme("system")}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[color:var(--px-text)] outline-none hover:bg-[color:var(--px-muted)] focus:bg-[color:var(--px-muted)]"
                >
                  <Monitor size={14} className={theme === "system" ? "text-[color:var(--px-primary)]" : "text-[color:var(--px-text-muted)]"} />
                  <span className={theme === "system" ? "font-bold text-[color:var(--px-primary)]" : ""}>System</span>
                </DropdownMenu.Item>
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>

          <DropdownMenu.Separator className="my-1 h-px bg-[color:var(--px-border)]" />
          
          {previewMode ? (
            <DropdownMenu.Item asChild>
              <Link
                href="/sign-in"
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-red-600 outline-none transition-colors hover:bg-red-50 focus:bg-red-50 dark:hover:bg-red-950/30 dark:focus:bg-red-950/30"
              >
                <LogOut size={16} />
                Exit Preview
              </Link>
            </DropdownMenu.Item>
          ) : (
            // `onSelect` is prevented so Radix does not close (and unmount)
            // the menu before the sign-out request completes. Closing the menu
            // cancelled the submission, which is why Sign out did nothing.
            <DropdownMenu.Item
              className="p-0"
              onSelect={(event) => event.preventDefault()}
            >
              <SignOutButton className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-red-600 outline-none transition-colors hover:bg-red-50 focus:bg-red-50 disabled:opacity-70 dark:hover:bg-red-950/30 dark:focus:bg-red-950/30" />
            </DropdownMenu.Item>
          )}

        </DropdownMenu.Content>
      </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
