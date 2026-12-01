"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ArrowRight, Compass, MousePointer2, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { dismissOnboardingChecklistAction } from "@/features/onboarding/actions";
import { buildProductTour, clampSpotlight, type SpotlightRect, type TourStep } from "@/lib/onboarding/product-tour";

const subscribe = () => () => {};
const noWelcome = () => false;

export function WelcomeGuide({ showWelcome, accountCreatedAtMs = null }: { showWelcome: boolean; accountCreatedAtMs?: number | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [invitationDismissed, setInvitationDismissed] = useState(!showWelcome);
  const [steps, setSteps] = useState<TourStep[]>([]);
  const [index, setIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<{ id: string; route: string; rect: SpotlightRect; panelAtTop: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const dismissed = useRef(!showWelcome);
  const launchFocus = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const youngAccount = useSyncExternalStore(subscribe, useCallback(() => {
    if (accountCreatedAtMs === null) return false;
    const age = Date.now() - accountCreatedAtMs;
    return age >= 0 && age < 3 * 86_400_000;
  }, [accountCreatedAtMs]), noWelcome);
  const open = steps.length > 0;
  const invitation = !invitationDismissed && youngAccount && !open;
  const step = steps[index];
  const ready = !!step && pathname === step.route;

  const dismiss = useCallback(() => {
    setInvitationDismissed(true);
    if (dismissed.current) return;
    dismissed.current = true;
    startTransition(async () => {
      try {
        await dismissOnboardingChecklistAction();
      } catch {
        dismissed.current = false;
      }
    });
  }, []);

  const begin = useCallback(() => {
    launchFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dismiss();
    const next = buildProductTour(pathname);
    setSteps(next);
    setIndex(0);
    setSpotlight(null);
    if (next[0]?.route !== pathname) router.push(next[0].route);
  }, [dismiss, pathname, router]);

  useEffect(() => {
    let frame = 0;
    const handle = () => {
      window.cancelAnimationFrame(frame);
      // Let the launch menu finish its Radix close/focus lifecycle first.
      frame = window.requestAnimationFrame(begin);
    };
    window.addEventListener("ptahx-open-guide", handle);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("ptahx-open-guide", handle);
    };
  }, [begin]);

  const end = () => {
    setSteps([]);
    setIndex(0);
    setSpotlight(null);
  };

  function move(next: number) {
    if (next >= steps.length) {
      end();
      return;
    }
    if (next < 0) return;
    // Keep the spotlight mounted during same-page steps so it glides to the next control.
    if (steps[next].route !== pathname) setSpotlight(null);
    setIndex(next);
    if (steps[next].route !== pathname) router.push(steps[next].route, { scroll: false });
  }

  useEffect(() => {
    if (!open || !step || !ready) return;
    let frame = 0;
    let target: HTMLElement | undefined;
    let scrolled = false;
    let panelAtTop: boolean | undefined;
    const findTarget = () => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>(step.selector));
      return nodes.find((node) => {
        const r = node.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";
      });
    };
    const update = () => {
      const next = findTarget();
      if (!next) {
        setSpotlight(null);
        return;
      }
      if (target !== next) { target = next; scrolled = false; panelAtTop = undefined; }
      if (!scrolled) {
        scrolled = true;
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target?.scrollIntoView?.({ block: "center", inline: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
      }
      const rect = clampSpotlight(next.getBoundingClientRect(), window.innerWidth, window.innerHeight);
      if (rect && panelAtTop === undefined) panelAtTop = rect.y + rect.height / 2 > window.innerHeight / 2;
      const top = panelAtTop ?? false;
      setSpotlight((previous) => {
        if (!rect) return previous?.route === step.route ? previous : null;
        if (previous?.id === step.id && previous.panelAtTop === top &&
          Object.keys(rect).every((key) => Math.abs(rect[key as keyof SpotlightRect] - previous.rect[key as keyof SpotlightRect]) < 1)) return previous;
        return { id: step.id, route: step.route, rect, panelAtTop: top };
      });
    };
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(update);
    };
    const main = document.getElementById("main-content");
    const observer = new MutationObserver(schedule);
    if (main) observer.observe(main, { childList: true, subtree: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    if (main) resize?.observe(main);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    schedule();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      resize?.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [open, step, ready]);

  const hole = ready && spotlight?.route === step?.route ? spotlight : null;
  const targetReady = hole?.id === step?.id;
  const nextStep = steps[index + 1];
  const nextPage = nextStep && nextStep.route !== step?.route;
  const pointerLeft = hole ? Math.max(0, hole.rect.x + hole.rect.width - 36) : 0;
  const pointerTop = hole ? Math.max(0, hole.rect.y + hole.rect.height - 36) : 0;

  return (
    <>
      <Dialog.Root open={invitation} onOpenChange={(value) => { if (!value) dismiss(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[110] bg-slate-950/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-[111] w-[min(92vw,25rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-5 text-[color:var(--px-text)] shadow-xl outline-none">
            <Compass aria-hidden className="mb-3 text-[color:var(--px-primary-ink)]" size={30} />
            <Dialog.Title className="text-xl font-black">Welcome to PtahX</Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-[color:var(--px-text-muted)]">See the key controls in a short visual tour, at your own pace.</Dialog.Description>
            <div className="mt-5 grid gap-2">
              <Button type="button" onClick={begin} disabled={pending}>Start visual tour</Button>
              <Button type="button" variant="ghost" onClick={dismiss}>Explore on my own</Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={open} onOpenChange={(value) => { if (!value) end(); }}>
        <Dialog.Portal>
          <Dialog.Overlay data-testid="product-tour-overlay" className="fixed inset-0 z-[120] overflow-hidden" style={{ background: hole ? "transparent" : "rgba(2,6,23,.72)" }}>
            {hole ? <div data-testid="product-tour-spotlight" aria-hidden="true" className="pointer-events-none absolute rounded-xl border-2 border-cyan-300 shadow-[0_0_0_200vmax_rgba(2,6,23,0.72)] motion-safe:transition-[left,top,width,height] motion-safe:duration-500 motion-safe:ease-in-out" style={{ left: hole.rect.x, top: hole.rect.y, width: hole.rect.width, height: hole.rect.height }} /> : null}
            {hole ? <div data-testid="product-tour-pointer" aria-hidden="true" className="pointer-events-none absolute z-10 motion-safe:transition-[left,top] motion-safe:duration-500 motion-safe:ease-in-out" style={{ left: pointerLeft, top: pointerTop }}><span className="ptahx-tour-pointer-icon grid size-9 place-items-center rounded-full bg-cyan-300 text-slate-950 shadow-lg ring-2 ring-white"><MousePointer2 size={22} fill="currentColor" /></span></div> : null}
          </Dialog.Overlay>
          <Dialog.Content
            ref={panel}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const focus = launchFocus.current;
              if (focus?.isConnected && focus.getClientRects().length) focus.focus();
              else document.getElementById("main-content")?.focus();
            }}
            onPointerDownOutside={(event) => event.preventDefault()}
            className={`fixed left-1/2 z-[121] grid w-[min(94vw,25rem)] -translate-x-1/2 gap-3 overflow-y-auto rounded-2xl border border-[color:var(--px-border)] bg-[color:var(--px-surface)] p-4 text-[color:var(--px-text)] shadow-2xl outline-none max-h-[40dvh] motion-safe:transition-[opacity] motion-safe:duration-200 ${hole?.panelAtTop ? "top-[max(12px,env(safe-area-inset-top))]" : "bottom-[max(12px,env(safe-area-inset-bottom))]"}`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-[color:var(--px-primary-ink)]">Visual tour · {index + 1} / {steps.length}</p>
              <button type="button" aria-label="Close visual tour" onClick={end} className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-[color:var(--px-muted)] focus-visible:ring-2 focus-visible:ring-[color:var(--px-focus)]"><X aria-hidden size={20} /></button>
            </div>
            <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[color:var(--px-muted)]"><div className="h-full rounded-full bg-[color:var(--px-primary)] motion-safe:transition-all" style={{ width: `${((index + 1) / Math.max(1, steps.length)) * 100}%` }} /></div>
            <Dialog.Title className="text-lg font-black">{step?.title ?? "Visual tour"}</Dialog.Title>
            <Dialog.Description className="text-sm leading-5 text-[color:var(--px-text-muted)]">{step?.body}</Dialog.Description>
            {ready && !targetReady ? <p role="status" className="text-xs text-[color:var(--px-text-muted)]">Finding the highlighted control… You can continue if it is not available.</p> : null}
            {nextPage ? <p className="text-xs font-medium text-[color:var(--px-primary-ink)]">Next page: {nextStep.title}. Select Next to open it.</p> : null}
            {!ready && step ? <p role="status" className="text-xs text-[color:var(--px-text-muted)]">Opening section… <button type="button" className="font-bold underline" onClick={() => router.push(step.route)}>Retry</button></p> : null}
            <div className="flex items-center justify-between gap-2">
              <Button type="button" variant="ghost" onClick={() => move(index - 1)} disabled={index === 0} aria-label="Previous step"><ArrowLeft aria-hidden size={18} /></Button>
              <button type="button" onClick={end} className="min-h-11 text-xs font-semibold text-[color:var(--px-text-muted)] underline-offset-4 hover:underline">Skip tour</button>
              <Button type="button" onClick={() => move(index + 1)}>{index === steps.length - 1 ? "Finish" : "Next"}<ArrowRight aria-hidden className="ml-2" size={16} /></Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
