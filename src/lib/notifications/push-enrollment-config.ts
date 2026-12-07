import "server-only";

// Enrollment is deliberately unavailable until an audited sender, VAPID
// configuration, dispatch lifecycle and coordinated DB rollout exist.
// Do not replace this with a public/client-controlled feature flag.
export function getPushEnrollmentConfig(): { publicKey: string } | null {
  return null;
}
