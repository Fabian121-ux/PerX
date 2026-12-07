import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

function setup() {
  type WorkerEvent = {
    data?: { json: () => unknown };
    notification?: { data?: { type?: string }; close: () => void };
    waitUntil: (promise: Promise<unknown>) => void;
  };
  const listeners = new Map<string, (event: WorkerEvent) => void>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const focus = vi.fn().mockResolvedValue(undefined);
  const matchAll = vi.fn().mockResolvedValue([]);
  const source = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
  runInNewContext(source, {
    self: {
      location: { origin: "https://ptahx.com" },
      registration: { showNotification },
      clients: { openWindow, matchAll },
      addEventListener: (name: string, handler: (event: WorkerEvent) => void) => listeners.set(name, handler),
    },
    URL,
  });
  async function dispatch(name: string, options: Omit<WorkerEvent, "waitUntil"> = {}) {
    const waits: Promise<unknown>[] = [];
    listeners.get(name)!({ ...options, waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  }
  return { showNotification, openWindow, matchAll, focus, dispatch };
}

describe("privacy-safe Web Push worker receive boundary", () => {
  it("handles a valid signal without any open page and uses only fixed branding and copy", async () => {
    const env = setup();
    await env.dispatch("push", {
      data: { json: () => ({ type: "ptahx-activity", version: 1, body: "private message", title: "private name", url: "https://untrusted.example", silent: false }) },
    });
    expect(env.showNotification).toHaveBeenCalledExactlyOnceWith("PtahX", {
      body: "You have new activity. Open PtahX to view it.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: "ptahx-activity",
      renotify: false,
      silent: true,
      data: { type: "ptahx-activity" },
    });
    expect(env.matchAll).not.toHaveBeenCalled();
  });

  it("ignores missing, malformed, unrelated and unsupported version payloads", async () => {
    const env = setup();
    await env.dispatch("push");
    await env.dispatch("push", { data: { json: () => { throw new SyntaxError("invalid JSON"); } } });
    for (const payload of [null, {}, { type: "other", version: 1 }, { type: "ptahx-activity", version: 2 }]) {
      await env.dispatch("push", { data: { json: () => payload } });
    }
    expect(env.showNotification).not.toHaveBeenCalled();
  });

  it("uses the existing fixed same-origin notification center when clicked", async () => {
    const env = setup();
    const close = vi.fn();
    await env.dispatch("notificationclick", { notification: { data: { type: "ptahx-activity" }, close } });
    expect(close).toHaveBeenCalledTimes(1);
    expect(env.openWindow).toHaveBeenCalledExactlyOnceWith("https://ptahx.com/app/notifications");
    env.matchAll.mockResolvedValue([{ url: "https://ptahx.com/app/notifications", focus: env.focus }]);
    await env.dispatch("notificationclick", { notification: { data: { type: "ptahx-activity" }, close } });
    expect(env.focus).toHaveBeenCalledTimes(1);
    expect(env.openWindow).toHaveBeenCalledTimes(1);
  });
});
