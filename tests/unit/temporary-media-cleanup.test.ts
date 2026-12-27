import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ query: vi.fn(), transaction: vi.fn(), deleteMany: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: () => ({ $queryRaw: mocks.query, $transaction: mocks.transaction }) }));
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({
  NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test///",
  SUPABASE_SERVICE_ROLE_KEY: "fake-test-secret",
  SUPABASE_AVATAR_BUCKET: "avatars",
  SUPABASE_LISTING_BUCKET: "listing-images",
  SUPABASE_MESSAGE_BUCKET: "message-images",
}) }));
import { cleanupTemporaryMedia } from "@/lib/uploads/temporary-media-cleanup";
describe("temporary media cleanup", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<void>) =>
      callback({ messageAttachment: { deleteMany: mocks.deleteMany } }));
  });
  afterEach(() => vi.unstubAllGlobals());
  it("requests bounded marked expired objects and normalizes the Storage URL", async () => {
    const key = "messages/c123/u456/mvp-00000000-0000-0000-0000-000000000001.jpg";
    mocks.query.mockResolvedValue([{ bucket_id: "message-images", name: key }]);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    expect(await cleanupTemporaryMedia(new Date("2026-12-27T12:00:00Z"))).toEqual({ scanned: 1, deleted: 1, failed: 0 });
    const [sql, cutoff] = mocks.query.mock.calls[0];
    expect(sql.join("?")).toContain("created_at <= ?");
    expect(sql.join("?")).toContain("name LIKE 'messages/%/mvp-%'");
    expect(sql.join("?")).toContain("ORDER BY created_at LIMIT 100");
    expect(cutoff).toEqual(new Date("2026-12-26T12:00:00Z"));
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { url: key } });
    expect(fetchMock).toHaveBeenCalledWith("https://storage.example.test/storage/v1/object/message-images",
      expect.objectContaining({ method: "DELETE", body: JSON.stringify({ prefixes: [key] }), cache: "no-store" }));
  });
  it("reports failed Storage deletion", async () => {
    mocks.query.mockResolvedValue([{ bucket_id: "message-images", name: "messages/c/u/mvp-example.jpg" }]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    expect(await cleanupTemporaryMedia()).toEqual({ scanned: 1, deleted: 0, failed: 1 });
  });
});
