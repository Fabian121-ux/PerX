import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getCurrentSessionTokenHash: vi.fn(),
  assertCanEditProfile: vi.fn(),
  assertCanPublish: vi.fn(),
  assertCanMessage: vi.fn(),
  assertAccountAccessWithClient: vi.fn(),
  getPrisma: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
  getCurrentSessionTokenHash: mocks.getCurrentSessionTokenHash,
}));
vi.mock("@/lib/account/enforcement", () => ({
  assertCanEditProfile: mocks.assertCanEditProfile,
  assertCanPublish: mocks.assertCanPublish,
  assertCanMessage: mocks.assertCanMessage,
  assertAccountAccessWithClient: mocks.assertAccountAccessWithClient,
}));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: mocks.getPrisma }));
vi.mock("@/lib/env", () => ({
  getServerEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test",
    SUPABASE_SERVICE_ROLE_KEY: "test-key",
    SUPABASE_AVATAR_BUCKET: "avatars",
    SUPABASE_LISTING_BUCKET: "listings",
    SUPABASE_MESSAGE_BUCKET: "message-images",
  }),
  getResolvedDataMode: () => "database",
  hasDatabaseUrl: () => true,
}));
import { POST as profilePost } from "@/app/api/profile/image/route";
import { POST as listingPost } from "@/app/api/opportunities/[opportunityId]/images/route";
import { POST as messagePost } from "@/app/api/messages/images/route";
import { isProfileImageStorageConfigured, uploadProfileImage } from "@/lib/uploads/profile-image";
import { isListingImageStorageConfigured, uploadListingImage } from "@/lib/uploads/listing-image";
import { downloadMessageImage, isMessageImageStorageConfigured, uploadMessageImage } from "@/lib/uploads/message-image";
import { IMAGE_UPLOADS_PAUSED_MESSAGE } from "@/lib/uploads/image-upload-policy";

describe("temporary image upload pause", () => {
  const file = new File(["image"], "photo.jpg", { type: "image/jpeg" });
  const context = { params: Promise.resolve({ opportunityId: "listing-1" }) };
  const request = () => new Request("http://localhost/upload", { method: "POST" });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1", roles: ["FOUNDER", "CLIENT", "FREELANCER", "MEMBER"] });
    mocks.getCurrentSessionTokenHash.mockResolvedValue("session");
    mocks.assertCanEditProfile.mockResolvedValue(null);
    mocks.assertCanPublish.mockResolvedValue(null);
    mocks.assertCanMessage.mockResolvedValue(null);
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("rejects new storage writes even when all buckets are configured", async () => {
    expect(isProfileImageStorageConfigured()).toBe(true);
    expect(isListingImageStorageConfigured()).toBe(true);
    expect(isMessageImageStorageConfigured()).toBe(true);
    await expect(uploadProfileImage({ file, extension: "jpg", userId: "user-1" })).rejects.toThrow(IMAGE_UPLOADS_PAUSED_MESSAGE);
    await expect(uploadListingImage({ file, extension: "jpg", userId: "user-1", opportunityId: "listing-1" })).rejects.toThrow(IMAGE_UPLOADS_PAUSED_MESSAGE);
    await expect(uploadMessageImage({ file, extension: "jpg", userId: "user-1", conversationId: "chat-1" })).rejects.toThrow(IMAGE_UPLOADS_PAUSED_MESSAGE);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects all upload routes before reading request bodies or writing records", async () => {
    const requests = [request(), request(), request()];
    const readers = requests.map((req) => vi.spyOn(req, "formData"));
    const responses = await Promise.all([profilePost(requests[0]), listingPost(requests[1], context), messagePost(requests[2])]);
    for (const response of responses) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: IMAGE_UPLOADS_PAUSED_MESSAGE });
    }
    for (const reader of readers) expect(reader).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.getPrisma).not.toHaveBeenCalled();
  });
  it("does not disable authenticated reads of already stored private images", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("existing photo"));
    const response = await downloadMessageImage("messages/chat-1/user-1/existing.jpg");
    expect(await response.text()).toBe("existing photo");
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/object/authenticated/"), expect.objectContaining({ method: "GET" }));
  });
});
