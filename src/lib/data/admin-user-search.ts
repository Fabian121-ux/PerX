import { createHash } from "node:crypto";

export function adminUserSearchScope(query: string) {
  return query ? "admin:users:" + createHash("sha256").update(query).digest("hex").slice(0, 24) : "admin:users";
}
