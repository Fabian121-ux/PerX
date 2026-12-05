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
      // A real database uniqueness violation occurs after invalidation.
      // Override only the generated token hash at the insert boundary, keeping
      // the actual transaction, update, and constraint enforcement intact.
      const proxy = new Proxy(database, {
        get(target, property) {
          if (property !== "$transaction") return Reflect.get(target, property, target);
          return async (...args: Parameters<typeof database.$transaction>) => {
            const [callback, options] = args;
            if (typeof callback !== "function") throw new Error("Expected callback transaction");
            return database.$transaction(async (tx) => {
              const transaction = new Proxy(tx, {
                get(client, key) {
                  if (key !== "passwordResetToken") return Reflect.get(client, key, client);
                  const tokens = client.passwordResetToken;
                  return new Proxy(tokens, {
                    get(delegate, operation) {
                      if (operation !== "create") return Reflect.get(delegate, operation, delegate);
                      return (input: Parameters<typeof tokens.create>[0]) => tokens.create({
                        ...input,
                        data: { ...input.data, tokenHash: hashResetToken(previous.token) },
                      });
                    },
                  });
                },
              });
              return callback(transaction);
            }, options);
          };
        },
      });
      getPrisma.mockReturnValue(proxy);
      await expect(issuePasswordResetToken({ userId: user.id })).rejects.toMatchObject({ code: "P2002" });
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
