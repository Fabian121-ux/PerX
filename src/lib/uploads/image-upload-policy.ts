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
