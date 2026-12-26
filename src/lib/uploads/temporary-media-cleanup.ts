import { getPrisma } from "@/lib/db/prisma";
import { getServerEnv } from "@/lib/env";
import { TEMPORARY_IMAGE_RETENTION_MS } from "./image-upload-policy";

type ObjectRow = { bucket_id: string; name: string };
/** Only explicitly marked MVP objects are eligible; legacy objects are preserved. */
export async function cleanupTemporaryMedia(now = new Date()) {
  const db = getPrisma();
  const env = getServerEnv();
  const base = env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !secret) throw new Error("Storage is not configured");
  const cutoff = new Date(now.getTime() - TEMPORARY_IMAGE_RETENTION_MS);
  const rows = await db.$queryRaw<ObjectRow[]>`
    SELECT bucket_id, name FROM storage.objects
    WHERE created_at <= ${cutoff}
      AND ((bucket_id = ${env.SUPABASE_AVATAR_BUCKET} AND name LIKE 'avatars/%/mvp-%')
        OR (bucket_id = ${env.SUPABASE_LISTING_BUCKET} AND name LIKE 'listings/%/mvp-%')
        OR (bucket_id = ${env.SUPABASE_MESSAGE_BUCKET} AND name LIKE 'messages/%/mvp-%'))
    ORDER BY created_at LIMIT 100
  `;
  let deleted = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      // Clear only matching references, never newer replacements.
      // Keep storage metadata until reconciliation succeeds so failures can retry.
      await db.$transaction(async tx => {
        if (row.name.startsWith("avatars/")) {
          await tx.user.updateMany({where:{imageStorageKey:row.name},data:{imageStorageKey:null,imageUrl:null}});
          await tx.profile.updateMany({where:{profileImageStorageKey:row.name},data:{profileImageStorageKey:null,profileImageUrl:null}});
        } else if (row.name.startsWith("listings/")) {
          const images = await tx.opportunityImage.findMany({where:{storageKey:row.name}});
          await tx.opportunityImage.deleteMany({where:{storageKey:row.name}});
          for (const image of images) {
            if (!image.isCover) continue;
            const cover = await tx.opportunityImage.findFirst({where:{opportunityId:image.opportunityId,isCover:true}});
            if (cover) continue;
            const next = await tx.opportunityImage.findFirst({where:{opportunityId:image.opportunityId},orderBy:{createdAt:"asc"}});
            if (next) await tx.opportunityImage.updateMany({where:{id:next.id},data:{isCover:true}});
          }
        } else {
          await tx.messageAttachment.deleteMany({where:{url:row.name}});
        }
      });
      const response = await fetch(`${base.replace(/\\/$/, "")}/storage/v1/object/${encodeURIComponent(row.bucket_id)}`, {
        method:"DELETE", headers:{apikey:secret,authorization:`Bearer ${secret}`,"content-type":"application/json"},
        body:JSON.stringify({prefixes:[row.name]}), cache:"no-store",
        signal:AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Storage deletion failed");
      deleted++;
    } catch { failed++; }
  }
  return { scanned:rows.length, deleted, failed };
}
