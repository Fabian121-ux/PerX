"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

// Only the guide's explicitly selected navigation trigger can open a menu.
// Normal user interaction retains the existing modal behavior.
export function useTourNavigationMenu<T extends HTMLElement>(triggerRef: RefObject<T | null>, onChange?: (open: boolean) => void) {
  const [open, setOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const callback = useRef(onChange);
  useEffect(() => { callback.current = onChange; }, [onChange]);
  useEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const show = () => { setTourOpen(true); setOpen(true); callback.current?.(true); };
    trigger.addEventListener("ptahx-tour-open-menu", show);
    return () => trigger.removeEventListener("ptahx-tour-open-menu", show);
  }, [triggerRef]);
  useEffect(() => {
    if (!tourOpen) return;
    const close = () => { setOpen(false); setTourOpen(false); callback.current?.(false); };
    window.addEventListener("ptahx-tour-close-menus", close);
    return () => window.removeEventListener("ptahx-tour-close-menus", close);
  }, [tourOpen]);
  return {
    open, tourOpen,
    onOpenChange(next: boolean) {
      setOpen(next);
      if (!next) setTourOpen(false);
      callback.current?.(next);
    },
  };
}
