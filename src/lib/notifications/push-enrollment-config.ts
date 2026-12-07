import "server-only";
import type { PushVapidConfig } from "./push-transport";

// Keep production sending and enrollment disabled until migration, role,
// scheduler and real-device checks are complete. Both paths will share this
// server-only readiness boundary; no client-controlled activation.
export function getPushDispatchConfig(): PushVapidConfig | null {
  return null;
}

export function getPushEnrollmentConfig(): { publicKey: string } | null {
  const config = getPushDispatchConfig();
  return config ? { publicKey: config.publicKey } : null;
}
