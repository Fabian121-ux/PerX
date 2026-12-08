import { createECDH } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { getPushDispatchConfig, getPushEnrollmentConfig, isPushSchemaReady } from "@/lib/notifications/push-enrollment-config";

vi.mock("server-only", () => ({}));

function fixture() {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const privateKey = pair.getPrivateKey();
  const padded = Buffer.concat([Buffer.alloc(32 - privateKey.length), privateKey]);
  return {
    NODE_ENV: "test" as const,
    PTAHX_WEB_PUSH_SCHEMA_READY: "true",
    PTAHX_WEB_PUSH_ENABLED: "true",
    VAPID_SUBJECT: "mailto:push@example.invalid",
    VAPID_PUBLIC_KEY: pair.getPublicKey().toString("base64url"),
    VAPID_PRIVATE_KEY: padded.toString("base64url"),
    CRON_SECRET: "fixture-only-0123456789-0123456789-abcdef",
  };
}

describe("server-only closed-app readiness", () => {
  it("defaults to disabled and keeps revocation independent of enrollment", () => {
    expect(getPushDispatchConfig({ NODE_ENV: "test" })).toBeNull();
    const env = { ...fixture(), PTAHX_WEB_PUSH_ENABLED: "false" };
    expect(isPushSchemaReady(env)).toBe(true);
    expect(getPushEnrollmentConfig(env)).toBeNull();
    expect(getPushDispatchConfig({ ...fixture(), PTAHX_WEB_PUSH_SCHEMA_READY: "false" })).toBeNull();
  });
  it("exposes only the public key to enrollment", () => {
    const env = fixture();
    expect(getPushDispatchConfig(env)).toEqual({ subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY });
    expect(getPushEnrollmentConfig(env)).toEqual({ publicKey: env.VAPID_PUBLIC_KEY });
  });
  it("fails closed on malformed or mismatched credentials", () => {
    const env = fixture();
    for (const change of [
      { VAPID_PUBLIC_KEY: env.VAPID_PUBLIC_KEY + "=" },
      { VAPID_PRIVATE_KEY: fixture().VAPID_PRIVATE_KEY },
      { VAPID_PRIVATE_KEY: "" },
      { VAPID_SUBJECT: "http://example.invalid" },
      { CRON_SECRET: "short" },
      { CRON_SECRET: " ".repeat(32) },
    ]) expect(getPushDispatchConfig({ ...env, ...change })).toBeNull();
  });
});
