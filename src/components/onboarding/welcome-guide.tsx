"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ArrowRight, Compass, MousePointer2, Pause, Play, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { dismissOnboardingChecklistAction } from "@/features/onboarding/actions";
import { buildProductTour, type SpotlightRect, type TourStep } from "@/lib/onboarding/product-tour";
import { findTourElement, findTourLink, getTourRect, tourMenuSelectors, tourRectsStable, waitForTourChange, TOUR_MODE_EVENT, type TourPlaybackMode } from "@/lib/onboarding/tour-playback";

const closeMenus = () => window.dispatchEvent(new Event("ptahx-tour-close-menus"));

type Scene = { title: string; body: string; rect: SpotlightRect | null; pointer: { x: number; y: number }; tapping: boolean; loading: boolean; atTop: boolean };

export function WelcomeGuide({ showWelcome }: { showWelcome: boolean }) {
  const pathname = usePathname();
  const routeRef = useRef(pathname);
  const [invitationDismissed, setInvitationDismissed] = useState(!showWelcome);
  const [dismissalError, setDismissalError] = useState(false);
  const [steps, setSteps] = useState<TourStep[]>([]);
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<TourPlaybackMode>("manual");
  const modeRef = useRef<TourPlaybackMode>("manual");
  const [scene, setScene] = useState<Scene>({ title: "", body: "", rect: null, pointer: { x: 24, y: 24 }, tapping: false, loading: false, atTop: false });
  const [pending, startTransition] = useTransition();
  const dismissed = useRef(!showWelcome);
  const launchFocus = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const activeRun = useRef<AbortController | null>(null);
  const open = steps.length > 0;
  // A member who has not chosen to start or skip the tour is still eligible.
  // Account age is not evidence that onboarding was actually seen.
  const invitation = showWelcome && !invitationDismissed && !open && !pending;
  const step = steps[index];

  useEffect(() => { routeRef.current = pathname; }, [pathname]);

  const changeMode = useCallback((next: TourPlaybackMode) => {
    modeRef.current = next;
    setMode(next);
    window.dispatchEvent(new Event(TOUR_MODE_EVENT));
  }, []);

  const dismiss = useCallback(() => {
    setInvitationDismissed(true);
    setDismissalError(false);
    if (dismissed.current) return;
    dismissed.current = true;
    startTransition(async () => {
      try { await dismissOnboardingChecklistAction(); }
      catch {
        dismissed.current = false;
        setDismissalError(true);
        setInvitationDismissed(false);
      }
    });
  }, []);

  const begin = useCallback(() => {
    activeRun.current?.abort();
    closeMenus();
    launchFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dismiss();
    const next = buildProductTour(pathname);
    setScene({ title: next[0]?.title ?? "Visual tour", body: next[0]?.body ?? "", rect: null, pointer: { x: window.innerWidth / 2, y: window.innerHeight / 3 }, tapping: false, loading: false, atTop: false });
    setSteps(next);
    setIndex(0);
    changeMode((window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false) ? "manual" : "playing");
  }, [changeMode, dismiss, pathname]);

  const end = useCallback(() => {
    activeRun.current?.abort();
    closeMenus();
    changeMode("manual");
    setSteps([]);
    setIndex(0);
    requestAnimationFrame(() => {
      const focus = launchFocus.current;
      if (focus?.isConnected && focus.getClientRects().length) focus.focus({ preventScroll: true });
      else document.getElementById("main-content")?.focus({ preventScroll: true });
    });
  }, [changeMode]);

  useEffect(() => {
    let frame = 0;
    const handle = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(begin);
    };
    window.addEventListener("ptahx-open-guide", handle);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("ptahx-open-guide", handle); };
  }, [begin]);

  // A persistent player sits above the real menus. Shield interaction with the
  // underlying app; allow only player controls and explicit safe navigation.
  useEffect(() => {
    if (!open) return;
    const focus = () => panel.current?.focus({ preventScroll: true });
    focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); end(); return; }
      const controls = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
      if (event.key === "Tab") {
        event.preventDefault();
        const current = controls.indexOf(document.activeElement as HTMLButtonElement);
        const next = current < 0 ? (event.shiftKey ? controls.length - 1 : 0) : (current + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
        controls[next]?.focus({ preventScroll: true });
      } else if (!panel.current?.contains(event.target as Node)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("keydown", keyboard, true);
    return () => { document.removeEventListener("keydown", keyboard, true); closeMenus(); };
  }, [open, end]);

  function move(next: number) {
    if (next >= steps.length) { end(); return; }
    if (next < 0) return;
    activeRun.current?.abort();
    closeMenus();
    changeMode(modeRef.current === "playing" ? "playing" : "manual");
    setIndex(next);
  }

  useEffect(() => {
    if (!open || !step) return;
    const controller = new AbortController();
    activeRun.current = controller;
    const signal = controller.signal;
    const reduceMotion = (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false);
    const duration = reduceMotion ? 0 : 650;
    const check = () => { if (signal.aborted) throw new Error("cancelled"); };
    async function wait(ms: number) {
      let remaining = Math.max(1, ms);
      while (remaining > 0 || modeRef.current === "paused" || document.visibilityState === "hidden") {
        check();
        if (modeRef.current === "paused" || document.visibilityState === "hidden") {
          await waitForTourChange(signal);
          continue;
        }
        const started = performance.now();
        await waitForTourChange(signal, remaining);
        remaining -= Math.max(0, performance.now() - started);
      }
      check();
    }
    async function until<T>(fn: () => T | undefined, attempts = 80): Promise<T | undefined> {
      for (let i = 0; i < attempts; i += 1) {
        await wait(0);
        const value = fn();
        if (value !== undefined) return value;
        await wait(125);
      }
      return undefined;
    }
    function update(patch: Partial<Scene>) {
      check();
      setScene((previous) => ({ ...previous, ...patch }));
    }
    async function point(target: HTMLElement, title: string, body: string) {
      await wait(0);
      update({ title, body, tapping: false, loading: false });
      const raw = target.getBoundingClientRect();
      // Keep the cursor visible while the actual scroll container moves.
      if (raw.top < 60 || raw.bottom > window.innerHeight - 110) {
        update({ rect: null, body: "Scrolling to the control…" });
        target.scrollIntoView?.({ block: "center", inline: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
        if (!reduceMotion) {
          let previous = target.getBoundingClientRect();
          let stable = 0;
          for (let attempt = 0; attempt < 18 && stable < 3; attempt += 1) {
            await wait(70);
            const next = target.getBoundingClientRect();
            stable = tourRectsStable(previous, next) ? stable + 1 : 0;
            previous = next;
          }
        }
      }
      const rect = await until(() => getTourRect(target) ?? undefined, 24);
      if (!rect || !target.isConnected) return false;
      update({ title, body, rect, pointer: { x: Math.max(0, Math.min(rect.x + rect.width / 2, window.innerWidth - 28)), y: Math.max(0, Math.min(rect.y + rect.height / 2, window.innerHeight - 28)) }, atTop: rect.y + rect.height / 2 > window.innerHeight / 2 });
      await wait(duration);
      return true;
    }
    async function tap(target: HTMLElement, title: string, body: string, action: () => void) {
      if (!(await point(target, title, body))) return false;
      update({ tapping: true });
      await wait(reduceMotion ? 0 : 230);
      check();
      if (!target.isConnected) return false;
      action();
      update({ tapping: false });
      return true;
    }

    async function navigate(route: string) {
      if (routeRef.current === route) return true;
      const preferMenu = route === "/app/settings" || route === "/app/service-center";
      let link = preferMenu ? undefined : findTourLink(route);
      if (!link) {
        for (const selector of tourMenuSelectors(route)) {
          const trigger = findTourElement(selector);
          if (!trigger) continue;
          const shown = await tap(trigger, "Open navigation", "Follow the cursor to the menu.", () => trigger.dispatchEvent(new Event("ptahx-tour-open-menu")));
          if (!shown) continue;
          const menu = await until(() => findTourElement('[data-tour-menu]'), 24);
          link = menu ? await until(() => findTourLink(route, menu), 12) : undefined;
          if (link) break;
          closeMenus();
          await wait(180);
        }
      }
      link ??= findTourLink(route);
      if (!link) return false;
      const destination = link;
      if (!(await tap(destination, "Open section", `Select the link for ${step.title}.`, () => {
        // The exact href was checked by findTourLink; this is an actual app link.
        if (destination.getAttribute("href") === route) destination.click();
      }))) return false;
      update({ rect: null, loading: true, title: "Opening section", body: "Waiting for the page to finish loading…" });
      const arrived = await until(() => routeRef.current === route ? true : undefined, 100);
      closeMenus();
      if (!arrived) return false;
      await wait(reduceMotion ? 0 : 250);
      return true;
    }

    async function advance(dwell: number) {
      while (modeRef.current !== "playing") { check(); await waitForTourChange(signal); }
      await wait(dwell);
      if (index === steps.length - 1) end();
      else setIndex(index + 1);
    }
    async function play() {
      if (!(await navigate(step.route))) {
        update({ rect: null, title: "Section unavailable", body: "This navigation link could not be opened. Use Next to continue.", loading: false });
        await advance(4500);
        return;
      }
      update({ title: step.title, body: step.body, loading: false });
      const target = await until(() => findTourElement(step.selector), 32);
      if (!target || !(await point(target, step.title, step.body))) {
        update({ rect: null, title: step.title, body: "This control is not available in your current view. Select Next to continue.", loading: false });
        await advance(4500);
        return;
      }
      // Play automatically after the explanation has been visible long enough.
      // Reduced-motion users start in manual mode; pause freezes every action.
      await advance(Math.max(3500, Math.min(6000, step.body.length * 36)));
    }
    void play().catch(() => {
      if (!signal.aborted) {
        update({ rect: null, title: "Tour interrupted", body: "Select Next to continue or close the tour.", loading: false, tapping: false });
        changeMode("manual");
      }
    });
    return () => { controller.abort(); closeMenus(); };
  }, [open, step, index, steps.length, changeMode, end]);

  return (
    <>
      <Dialog.Root open={invitation} onOpenChange={(value) => { if (!value) dismiss(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[110] bg-slate-950/60" />
          <Dialog.Content onPointerDownOutside={(event) => event.preventDefault()} className="fixed left-1/2 top-1/2 z-[111] w-[min(92vw,25rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-5 text-[color:var(--px-text)] shadow-xl outline-none">
            <Compass aria-hidden className="mb-3 text-[color:var(--px-primary-ink)]" size={30} />
            <Dialog.Title className="text-xl font-black">Welcome to PtahX</Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-[color:var(--px-text-muted)]">Learn how to find opportunities, build connections, publish updates and use the platform. Take the guided walkthrough at your own pace.</Dialog.Description>
            <div className="mt-5 grid gap-2">
              {dismissalError ? <p role="alert" className="text-sm text-[color:var(--px-text)]">We could not save your welcome preference. Please try again.</p> : null}
              <Button type="button" onClick={begin} disabled={pending}>Start visual tour</Button>
              <Button type="button" variant="ghost" onClick={dismiss}>Explore on my own</Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {open && createPortal(
        <div data-tour-player="true" className="fixed inset-0 z-[150] pointer-events-none">
          <div data-testid="product-tour-overlay" className="pointer-events-auto absolute inset-0 overflow-hidden" onPointerDown={(event) => event.preventDefault()} onWheel={(event) => event.stopPropagation()} style={{ touchAction: "none", background: scene.rect ? "transparent" : "rgba(2,6,23,.20)" }}>
            {scene.rect ? <div data-testid="product-tour-spotlight" aria-hidden="true" className="pointer-events-none absolute rounded-lg border-2 border-amber-300 shadow-[0_0_0_200vmax_rgba(0,0,0,0.38)] motion-safe:transition-[left,top,width,height] motion-safe:duration-500 motion-safe:ease-in-out" style={{ left: scene.rect.x, top: scene.rect.y, width: scene.rect.width, height: scene.rect.height }} /> : null}
          </div>
          <div data-testid="product-tour-pointer" data-tapping={scene.tapping} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 z-10 motion-safe:transition-transform motion-safe:duration-[650ms] motion-safe:ease-in-out" style={{ transform: `translate3d(${scene.pointer.x}px, ${scene.pointer.y}px, 0)` }}>
            <span className={`relative grid size-8 place-items-center text-amber-200 drop-shadow-[0_1px_2px_rgba(0,0,0,.9)] ${scene.tapping ? "motion-safe:scale-90" : ""}`}><MousePointer2 size={24} fill="currentColor" className="stroke-slate-950" />{scene.tapping ? <span className="absolute -left-2 -top-2 size-8 rounded-full border-2 border-amber-300 motion-safe:animate-ping" /> : null}</span>
          </div>
          <div ref={panel} role="dialog" aria-modal="true" aria-label={scene.title} tabIndex={-1} className={`pointer-events-auto absolute left-1/2 z-20 w-[min(94vw,24rem)] -translate-x-1/2 rounded-xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] px-3 py-2 text-[color:var(--px-text)] shadow-xl outline-none ${scene.atTop ? "top-[max(8px,env(safe-area-inset-top))]" : "bottom-[max(8px,env(safe-area-inset-bottom))]"}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0"><p className="text-[10px] font-semibold text-[color:var(--px-text-muted)]">Tour · {index + 1}/{steps.length} {scene.loading ? "· Loading" : mode === "paused" ? "· Paused" : ""}</p><h2 className="text-sm font-bold">{scene.title}</h2></div>
              <button type="button" aria-label="Close visual tour" onClick={end} className="grid size-11 shrink-0 place-items-center rounded-lg focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><X size={18} aria-hidden /></button>
            </div>
            <p aria-live="polite" className="text-xs leading-4 text-[color:var(--px-text-muted)]">{scene.body}</p>
            <div className="flex items-center justify-between gap-1">
              <button type="button" aria-label="Previous step" disabled={index === 0} onClick={() => move(index - 1)} className="grid size-11 place-items-center disabled:opacity-40"><ArrowLeft size={18} aria-hidden /></button>
              <button type="button" onClick={() => changeMode(mode === "playing" ? "paused" : "playing")} className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold">{mode === "playing" ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}{mode === "playing" ? "Pause" : "Play"}</button>
              <button type="button" onClick={end} className="min-h-11 text-xs font-semibold text-[color:var(--px-text-muted)]">Skip tour</button>
              <button type="button" onClick={() => move(index + 1)} className="inline-flex min-h-11 items-center gap-1 text-xs font-bold text-[color:var(--px-primary-ink)]">{index === steps.length - 1 ? "Finish" : "Next"}<ArrowRight size={16} aria-hidden /></button>
            </div>
            <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-[color:var(--px-muted)]"><div className="h-full bg-[color:var(--px-primary)] motion-safe:transition-all" style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>
          </div>
        </div>, document.body
      )}
    </>
  );
}
