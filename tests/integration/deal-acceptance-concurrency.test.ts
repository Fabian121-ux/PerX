import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import * as databaseModule from "@/lib/db/prisma";
import { acceptProposalAction } from "@/features/proposals/actions";
import { createSession } from "@/lib/auth/session";
import { setCachedDataModeForTest } from "@/lib/env";
import { getIsolatedTestDatabaseUrl } from "../e2e/utils/db-guard";
import { authorizationFixtures, createAuthorizationDatabase } from "../utils/authorization-fixtures";

const requestCookies = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => requestCookies.has(name) ? { value: requestCookies.get(name) } : undefined,
    has: (name: string) => requestCookies.has(name),
    set: (name: string, value: string) => requestCookies.set(name, value),
  }),
  headers: async () => new Headers({ "user-agent": "PtahX concurrency integration" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn(() => undefined) }));

// Immutable submitted terms cannot be deleted. Only run this test in a fresh,
// dedicated, disposable database explicitly selected by the isolated CI job.
const enabled = process.env.PTAHX_TEST_DEAL_CONCURRENCY === "1";
const testDbUrl = enabled ? getIsolatedTestDatabaseUrl() : null;
if (enabled && (!testDbUrl || new URL(testDbUrl).pathname !== "/perx_test_deal_concurrency")) {
  throw new Error("Deal concurrency test requires its dedicated loopback test database.");
}

describe.runIf(enabled)("Concurrent exact-version agreement acceptance", () => {
  let database: ReturnType<typeof createAuthorizationDatabase>;

  beforeAll(() => {
    database = createAuthorizationDatabase();
    vi.stubEnv("DATABASE_URL", testDbUrl!);
    vi.stubEnv("DIRECT_URL", testDbUrl!);
    vi.stubEnv("PERX_DATA_MODE", "database");
    setCachedDataModeForTest("database");
  });

  afterAll(async () => {
    await database?.$disconnect();
    setCachedDataModeForTest(undefined);
    vi.unstubAllEnvs();
  });

  it("both simultaneous requests reopen one agreement and create one set of events", async () => {
    const f = authorizationFixtures(database);
    const client = await f.user(["CLIENT"]);
    const provider = await f.user(["FREELANCER"]);
    const listing = await f.opportunity(client.id);
    const conversation = await f.conversation([client.id, provider.id]);
    const proposal = await f.proposal(provider.id, listing.id);
    await database.proposal.update({
      where: { id: proposal.id },
      data: { conversationId: conversation.id },
    });
    const versionId = proposal.versions[0].id;
    const getPrisma = vi.spyOn(databaseModule, "getPrisma").mockReturnValue(database);
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    let arrivals = 0;
    // Gate only the transaction boundary. Both real reads must finish before
    // either write starts; each callback opens its own real PG transaction.
    const proxy = new Proxy(database, {
      get(target, property) {
        if (property === "$transaction") {
          return async (...args: Parameters<typeof database.$transaction>) => {
            arrivals++;
            if (arrivals === 2) release();
            await barrier;
            return database.$transaction(...args);
          };
        }
        return Reflect.get(target, property, target);
      },
    });
    try {
      await createSession(client.id);
      getPrisma.mockReturnValue(proxy);
      const form = () => {
        const data = new FormData();
        data.set("versionId", versionId);
        return data;
      };
      const timeout = setTimeout(release, 8_000);
      let results: PromiseSettledResult<unknown>[];
      try {
        results = await Promise.allSettled([acceptProposalAction(form()), acceptProposalAction(form())]);
      } finally {
        clearTimeout(timeout);
      }
      expect(arrivals).toBe(2);
      const deals = await database.deal.findMany({ where: { proposalId: proposal.id } });
      expect(deals).toHaveLength(1);
      expect(deals[0]).toMatchObject({ proposalVersionId: versionId, status: "IN_PROGRESS", settlementMode: "PROVIDER_DISABLED" });
      for (const result of results) {
        expect(result).toMatchObject({
          status: "rejected",
          reason: { digest: `NEXT_REDIRECT;replace;/app/deals/${deals[0].id};307;` },
        });
      }
      expect(await database.proposalVersion.findUnique({ where: { id: versionId } })).toMatchObject({ status: "ACCEPTED" });
      expect(await database.conversationEvent.count({ where: { proposalVersionId: versionId, type: "PROPOSAL_ACCEPTED" } })).toBe(1);
      expect(await database.conversationEvent.count({ where: { dealId: deals[0].id, type: "DEAL_CREATED" } })).toBe(1);
      expect(await database.notification.count({ where: { userId: provider.id, title: "Proposal accepted" } })).toBe(1);
      expect(await database.release.count({ where: { dealId: deals[0].id } })).toBe(0);
      expect(await database.ledgerEntry.count({ where: { dealId: deals[0].id } })).toBe(0);
    } finally {
      release();
      getPrisma.mockRestore();
      requestCookies.clear();
    }
  }, 45_000);
});
