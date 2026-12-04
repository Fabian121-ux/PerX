import { afterEach, describe, expect, it, vi } from "vitest";
import { boundedPhotoSize, prepareBrowserPhoto } from "@/lib/uploads/prepare-browser-photo";

afterEach(() => vi.unstubAllGlobals());

describe("existing photo upload optimization", () => {
  it("preserves aspect ratio and never upscales", () => {
    expect(boundedPhotoSize(4000, 2000, 1920)).toEqual({ width: 1920, height: 960 });
    expect(boundedPhotoSize(2000, 4000, 768)).toEqual({ width: 384, height: 768 });
    expect(boundedPhotoSize(300, 200, 768)).toEqual({ width: 300, height: 200 });
  });

  it("leaves small JPEGs and PNG/WebP unchanged", async () => {
    const decode = vi.fn();
    vi.stubGlobal("createImageBitmap", decode);
    for (const file of [
      new File(["small"], "photo.jpg", { type: "image/jpeg" }),
      new File([new Uint8Array(300000)], "photo.png", { type: "image/png" }),
      new File([new Uint8Array(300000)], "photo.webp", { type: "image/webp" }),
    ]) expect(await prepareBrowserPhoto(file, 768)).toBe(file);
    expect(decode).not.toHaveBeenCalled();
  });

  it("returns a smaller JPEG and releases the decoded bitmap", async () => {
    const file = new File([new Uint8Array(500000)], "photo.jpg", { type: "image/jpeg" });
    const close = vi.fn(), drawImage = vi.fn();
    const bitmap = { width: 4000, height: 2000, close };
    const canvas = {
      width: 0, height: 0,
      getContext: () => ({ drawImage }),
      toBlob: (callback: (blob: Blob) => void) => callback(new Blob([new Uint8Array(50000)], { type: "image/jpeg" })),
    };
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
    vi.stubGlobal("document", { createElement: () => canvas });
    const result = await prepareBrowserPhoto(file, 1920);
    expect(result.size).toBe(50000);
    expect(result.name).toBe(file.name);
    expect(result.type).toBe("image/jpeg");
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1920, 960);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("falls back to the original if decoding fails", async () => {
    const file = new File([new Uint8Array(500000)], "photo.jpg", { type: "image/jpeg" });
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("Decode unavailable")));
    expect(await prepareBrowserPhoto(file, 768)).toBe(file);
  });
});
