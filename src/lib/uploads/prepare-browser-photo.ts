/**
 * Optional upload optimization. Never changes the allowed formats or server
 * limits, never touches existing stored media, and retains the original if
 * encoding is unsupported, fails, or would make the file larger.
 * PNG/WebP are left untouched to avoid altering transparency or animation.
 */
export function boundedPhotoSize(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function prepareBrowserPhoto(file: File, maxEdge: number): Promise<File> {
  if (file.type !== "image/jpeg" || file.size < 256 * 1024 ||
      !/\.jpe?g$/i.test(file.name) || typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const size = boundedPhotoSize(bitmap.width, bitmap.height, maxEdge);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob || blob.type !== "image/jpeg" || blob.size === 0 || blob.size >= file.size) return file;
    return new File([blob], file.name, { type: blob.type, lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
