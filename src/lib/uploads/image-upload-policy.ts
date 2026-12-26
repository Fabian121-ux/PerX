/** Temporary product restriction: no new image uploads until VPS storage is ready.
 * Intentionally independent of Supabase credentials so configuration cannot
 * accidentally re-enable writes. Existing reads and user-authorized deletes
 * do not use this guard.
 */
export const IMAGE_UPLOADS_PAUSED_MESSAGE = "Image uploads are temporarily paused.";

export function areImageUploadsPaused(): boolean {
  return true;
}

export function assertImageUploadsAllowed() {
  if (areImageUploadsPaused()) throw new Error(IMAGE_UPLOADS_PAUSED_MESSAGE);
}

/** Shared MVP limits; activation remains blocked until cleanup is verified. */
export const TEMPORARY_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
export const TEMPORARY_IMAGE_RETENTION_MS = 24 * 60 * 60 * 1000;
export const TEMPORARY_IMAGE_STORAGE_BUDGET_BYTES = 800_000_000;
export const TEMPORARY_IMAGE_NOTICE = "Images uploaded during the MVP are temporary and scheduled for deletion after 24 hours. We are working on long-term storage. Keep your original image.";
