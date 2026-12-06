import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/email/service", () => ({
  getEmailProvider: () => ({ send }),
  isEmailDeliveryConfigured: () => true,
}));

import { deliverEmailVerification } from "@/lib/auth/email-verification-delivery";

describe("verification email delivery identity", () => {
  beforeEach(() => {
    send.mockReset().mockResolvedValue({ provider: "resend", status: "delivered" });
  });

  it("deduplicates repeated delivery of one issuance, not separate issuances with the same code", async () => {
    const input = { grantId: "fixture-grant-a", email: "member@example.invalid", code: "123456", expiresAt: new Date("2099-01-01T00:00:00Z") };
    await deliverEmailVerification(input);
    await deliverEmailVerification(input);
    await deliverEmailVerification({ ...input, grantId: "fixture-grant-b" });
    const keys = send.mock.calls.map(([message]) => message.idempotencyKey as string);
    expect(keys[0]).toMatch(/^email-code-[a-f0-9]{64}$/);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("uses only issuance identity, independent of recipient or code values", async () => {
    const grantId = "fixture-grant-c";
    const expiresAt = new Date("2099-01-01T00:00:00Z");
    await deliverEmailVerification({ grantId, expiresAt, email: "member@example.invalid", code: "111111" });
    await deliverEmailVerification({ grantId, expiresAt, email: "other@example.invalid", code: "222222" });
    expect(send.mock.calls[0][0].idempotencyKey).toBe(send.mock.calls[1][0].idempotencyKey);
  });
});
