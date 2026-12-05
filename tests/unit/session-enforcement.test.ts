import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  deleteSession: vi.fn(),
  enforcementFindMany: vi.fn(),
  sessionFindUnique: vi.fn(),
  sessionUpdateMany: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => ({ value: "session-token" }),
    has: () => true,
  })),
  headers: vi.fn(async () => new Headers()),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
  redirect: vi.fn(),
}));
vi.mock("@/lib/env", () => ({
  getServerEnv: vi.fn(() => ({ SESSION_COOKIE_NAME: "ptahx_session" })),
  hasDatabaseUrl: vi.fn(() => true),
}));
vi.mock("@/lib/db/prisma", () => ({
  getPrisma: vi.fn(() => ({
    enforcementAction: { findMany: mocks.enforcementFindMany },
    session: {
      deleteMany: mocks.deleteSession,
      findUnique: mocks.sessionFindUnique,
      updateMany: mocks.sessionUpdateMany,
    },
  })),
}));

import { getCurrentUser, touchCurrentSession, validateCurrentSessionAccess } from "@/lib/auth/session";

function sessionUser(overrides: Record<string, unknown> = {}) {
  return {
    accountClassification: "PUBLIC_BETA_USER",
    bannedAt: null,
    connectionRequestsRestrictedUntil: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    deactivatedAt: null,
    email: "user@example.test",
    emailVerifiedAt: null,
    enforcementReasonPublic: null,
    id: "user-1",
    imageUrl: null,
    isActive: true,
    messagingRestrictedUntil: null,
    name: "Test User",
    onboardingDismissedAt: null,
    profile: null,
    publishingRestrictedUntil: null,
    roles: [],
    suspendedAt: null,
    suspendedUntil: null,
    username: "test-user",
    verificationStatus: "VERIFIED",
    ...overrides,
  };
}

describe("session account enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enforcementFindMany.mockResolvedValue([]);
    mocks.deleteSession.mockReset().mockResolvedValue({ count: 1 });
    mocks.sessionUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("rejects a currently suspended session and revokes its session record", async () => {
    mocks.sessionFindUnique.mockResolvedValue({
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      id: "session-1",
      user: sessionUser({
        suspendedAt: new Date("2026-01-01T00:00:00.000Z"),
        suspendedUntil: new Date("2099-01-01T00:00:00.000Z"),
      }),
    });

    await expect(getCurrentUser()).resolves.toBeNull();
    expect(mocks.deleteSession).toHaveBeenCalledWith({
      where: { id: "session-1" },
    });
  });

  it("denies an expired session even when another request already removed it", async () => {
    mocks.sessionFindUnique.mockResolvedValue({
      expiresAt: new Date(0),
      id: "session-1",
      user: sessionUser(),
    });
    mocks.deleteSession.mockResolvedValue({ count: 0 });
    await expect(getCurrentUser()).resolves.toBeNull();
    await expect(validateCurrentSessionAccess()).resolves.toBe(false);
    expect(mocks.deleteSession).toHaveBeenCalledWith({ where: { id: "session-1" } });
    expect(mocks.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("fails closed when invalid-session cleanup encounters a database error", async () => {
    mocks.sessionFindUnique.mockResolvedValue({
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      id: "session-1",
      user: sessionUser({ isActive: false }),
    });
    mocks.deleteSession.mockRejectedValue(new Error("cleanup unavailable"));
    await expect(getCurrentUser()).resolves.toBeNull();
    await expect(touchCurrentSession()).resolves.toBe(false);
    expect(mocks.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("allows an expired suspension and touches the still-valid session", async () => {
    mocks.sessionFindUnique.mockResolvedValue({
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      id: "session-1",
      user: sessionUser({
        suspendedAt: new Date("2026-01-01T00:00:00.000Z"),
        suspendedUntil: new Date("2026-01-02T00:00:00.000Z"),
      }),
    });

    await expect(getCurrentUser()).resolves.toMatchObject({ id: "user-1" });
    await expect(touchCurrentSession()).resolves.toBe(true);
    expect(mocks.sessionUpdateMany).toHaveBeenCalled();
  });

  it("maps profile discovery and messaging privacy from the session", async () => {
    mocks.sessionFindUnique.mockResolvedValue({
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      id: "session-1",
      user: sessionUser({
        profile: {
          allowConnectionRequests: false,
          allowMessagesFromConnections: false,
          allowMessagesFromMembers: true,
          averageRating: 0,
          biography: "Biography",
          completedDeals: 0,
          headline: "Headline",
          isDiscoverable: true,
          location: "Location",
          profileCompleteness: 80,
          profileImageUrl: null,
          showLastActiveTime: true,
          showLocation: false,
          showPresence: true,
          showSkills: false,
          skills: [],
          trustScore: 0,
        },
      }),
    });

    await expect(getCurrentUser()).resolves.toMatchObject({
      profile: {
        allowConnectionRequests: false,
        allowMessagesFromConnections: false,
        allowMessagesFromMembers: true,
        isDiscoverable: true,
        showLocation: false,
        showSkills: false,
      },
    });
  });

  it("rejects a banned account even when isActive was not independently cleared", async () => {
    mocks.sessionFindUnique.mockResolvedValue({
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      id: "session-1",
      user: sessionUser({ bannedAt: new Date("2026-01-01T00:00:00.000Z") }),
    });

    await expect(getCurrentUser()).resolves.toBeNull();
    expect(mocks.deleteSession).toHaveBeenCalled();
  });
});
