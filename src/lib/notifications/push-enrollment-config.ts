import "server-only";
import { createECDH, timingSafeEqual } from "node:crypto";
import type { PushVapidConfig } from "./push-transport";

// Set only after all three migrations and runtime/scheduler grants have been
// verified. Separate from the sender switch so revocation stays accessible.
export function isPushSchemaReady(env: NodeJS.ProcessEnv = process.env) {
  return env.PTAHX_WEB_PUSH_SCHEMA_READY === "true";
}

function canonicalKey(input: string | undefined, length: number) {
  if (!input || input.length > 100 || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const decoded = Buffer.from(input, "base64url");
  return decoded.length === length && decoded.toString("base64url") === input ? decoded : null;
}

function validSubject(subject: string) {
  if (subject.length > 254 || /[\s\\]/.test(subject)) return false;
  if (/^mailto:[^@/?#]+@[^@/?#]+\.[^@/?#]+$/.test(subject)) return true;
  try {
    const url = new URL(subject);
    return url.protocol === "https:" && !url.username && !url.password && !url.hash && !url.search;
  } catch { return false; }
}

// Fail closed by default. Only an operator can enable both explicit gates;
// malformed/mismatched credentials must never break unrelated app pages.
export function getPushDispatchConfig(env: NodeJS.ProcessEnv = process.env): PushVapidConfig | null {
  if (!isPushSchemaReady(env) || env.PTAHX_WEB_PUSH_ENABLED !== "true") return null;
  const subject = env.VAPID_SUBJECT;
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  const secret = env.CRON_SECRET;
  if (!subject || !validSubject(subject) || !publicKey || !privateKey ||
      !secret || secret.length < 32 || secret.length > 512 || !/^[\x21-\x7e]+$/.test(secret)) return null;
  const publicBytes = canonicalKey(publicKey, 65);
  const privateBytes = canonicalKey(privateKey, 32);
  if (!publicBytes || publicBytes[0] !== 4 || !privateBytes) return null;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(privateBytes);
    if (!timingSafeEqual(ecdh.getPublicKey(), publicBytes)) return null;
  } catch { return null; }
  return { subject, publicKey, privateKey };
}

export function getPushEnrollmentConfig(env: NodeJS.ProcessEnv = process.env): { publicKey: string } | null {
  const config = getPushDispatchConfig(env);
  return config ? { publicKey: config.publicKey } : null;
}
