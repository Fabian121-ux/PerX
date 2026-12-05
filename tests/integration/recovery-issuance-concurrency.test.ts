import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import * as databaseModule from "@/lib/db/prisma";
import {
  hashResetToken,
  issuePasswordResetToken,
  MAX_ACTIVE_RESET_TOKENS_PER_USER,
} from "@/lib/auth/password-reset";
import { getIsolatedTestDatabaseUrl } from "../e2e/utils/db-guard";
import { authorizationFixtures, createAuthorizationDatabase } from "../utils/authorization-fixtures";

// Committed fixture rows and independent transactions are confined to the
// explicitly selected disposable database used by the concurrency CI step.
const enabled = process.env.PTAHX_TEST_AUTH_CONCURRENCY === "1";
const testDbUrl = enabled ? getIsolatedTestDatabaseUrl() : null;
if (enabled && (!testDbUrl || new URL(testDbUrl).pathname !== "/perx_test_deal_concurrency")) {
  throw new Error("Recovery concurrency requires the dedicated loopback CI database.");
}

describe.runIf(enabled)("Password recovery issuance on real PostgreSQL", () => {
  let database: ReturnType<typeof createAuthorizationDatabase>;

  beforeAll(() => {
    database = createAuthorizationDatabase();
  });

  afterAll(async () => {
    await database?.$disconnect();
  });

  it("enforces the existing request cap across independent simultaneous transactions", async () => {
    const user = await authorizationFixtures(database).user();
    const getPrisma = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(database);
    try {
      const results = await Promise.allSettled(
        Array.from({ length: MAX_ACTIVE_RESET_TOKENS_PER_USER + 1 }, () =>
          issuePasswordResetToken({ userId: user.id }),
        ),
      );
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(MAX_ACTIVE_RESET_TOKENS_PER_USER);
      expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
      for (const result of results) {
        if (result.status === "rejected") {
          expect(result.reason).toMatchObject({ message: "Password reset request limit reached." });
        }
      }
      const grants = await database.passwordResetToken.findMany({
        where: { userId: user.id },
        select: { consumedAt: true, expiresAt: true, tokenHash: true },
      });
      expect(grants).toHaveLength(MAX_ACTIVE_RESET_TOKENS_PER_USER);
      const active = grants.filter((grant) => grant.consumedAt === null);
      expect(active).toHaveLength(1);
      expect(active[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
      expect(results.some((result) => result.status === "fulfilled" &&
        hashResetToken(result.value.token) === active[0].tokenHash)).toBe(true);
    } finally {
      getPrisma.mockRestore();
    }
  }, 45_000);

  it("preserves a previous valid grant when a replacement insert fails", async () => {
    const user = await authorizationFixtures(database).user();
    const getPrisma = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(database);
    try {
      const previous = await issuePasswordResetToken({ userId: user.id });
      // A nonexistent admin reference forces a real foreign-key failure after
      // invalidation; no production account, admin session or email is used.
      await expect(issuePasswordResetToken({
        userId: user.id,
        requestedByAdminId: randomUUID(),
      })).rejects.toMatchObject({ code: "P2003" });
      const grants = await database.passwordResetToken.findMany({
        where: { userId: user.id },
        select: { consumedAt: true, expiresAt: true, tokenHash: true },
      });
      expect(grants).toHaveLength(1);
      expect(grants[0]).toMatchObject({
        consumedAt: null,
        tokenHash: hashResetToken(previous.token),
        expiresAt: previous.expiresAt,
      });
    } finally {
      getPrisma.mockRestore();
    }
  }, 30_000);
});
