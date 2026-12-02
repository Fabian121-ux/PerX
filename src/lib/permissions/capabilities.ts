export const roleLabels = {
  ADMIN: "Admin",
  CLIENT: "Client",
  FOUNDER: "Founder",
  FREELANCER: "Freelancer",
  INVESTOR: "Investor",
  MEMBER: "Member",
  MASTER_ADMIN: "Master Admin",
  PROPERTY_OWNER: "Property Owner",
  INTERNAL_TESTER: "Internal Tester",
} as const;

export type RoleName = keyof typeof roleLabels;

/**
 * Roles a user may grant themselves from /app/roles.
 *
 * CLIENT, FOUNDER and PROPERTY_OWNER are deliberately absent: each carries
 * `opportunity:create`, so offering them here would make self-assignment a
 * bypass of trader review and the Create authorization gate decorative.
 * Creation access is requested through the trader application and granted by
 * server-side eligibility checks or authorized exception review. What remains are descriptive roles carrying no publishing
 * capability.
 *
 * Lives here, beside `roleLabels`, rather than in `src/features/roles/actions.ts`:
 * that module is `"use server"`, which may export only async functions, so a
 * client-rendered page cannot import a constant from it. This module has no
 * imports at all and is safe on both sides.
 *
 * The roles page renders this set directly. It previously kept its own list of
 * five, and the drift between the two WAS the bug - a second list guarantees it
 * recurs.
 */
export const selfAssignableRoles: ReadonlySet<RoleName> = new Set<RoleName>([
  "FREELANCER",
  "INVESTOR",
]);

export type Capability =
  | "admin:access"
  | "admin:moderate"
  | "appeals:review"
  | "audit:read"
  | "broadcasts:create"
  | "conversation:read:participant"
  | "deal:transition:participant"
  | "deals:review"
  | "deal:view:participant"
  | "enforcement:manage"
  | "internal:tester"
  | "master:admin"
  | "opportunity:create"
  | "opportunity:moderate"
  | "opportunity:update:own"
  | "messages:moderate"
  | "policies:manage"
  | "proposal:create"
  | "proposal:decide:received"
  | "reports:review"
  | "review:create:eligible"
  | "settings:manage"
  | "support:manage"
  | "trust:configure"
  | "trust:read"
  | "trust:recalculate"
  | "trust:review"
  | "users:manage"
  | "users:read"
  /**
   * Sign a user out of every device.
   *
   * Separate from `users:manage` (which issues a reset link the user chooses to
   * act on) because revocation takes effect immediately and without consent -
   * it is the correct response to a stolen session, and the wrong thing to
   * hand out casually. Kept distinct from `enforcement:manage` because that
   * path deliberately requires a moderation case, and locking out a compromised
   * account should not wait for one.
   */
  | "users:sessions:revoke";

// Standard membership can participate in existing non-custodial agreements.
// These capabilities do not authorize a particular record: server actions
// must still check account enforcement, participant identity, listing ownership,
// moderation and the exact submitted version. Publishing/admin permissions
// remain separately restricted.
const memberDealCapabilities: Capability[] = [
  "proposal:create",
  "proposal:decide:received",
  "deal:view:participant",
  "deal:transition:participant",
  "review:create:eligible",
];

const capabilitiesByRole: Record<RoleName, Capability[]> = {
  MASTER_ADMIN: [
    "admin:access",
    "admin:moderate",
    "appeals:review",
    "audit:read",
    "broadcasts:create",
    "conversation:read:participant",
    "deal:transition:participant",
    "deals:review",
    "deal:view:participant",
    "enforcement:manage",
    "master:admin",
    "messages:moderate",
    "opportunity:create",
    "opportunity:moderate",
    "opportunity:update:own",
    "policies:manage",
    "proposal:create",
    "proposal:decide:received",
    "reports:review",
    "review:create:eligible",
    "settings:manage",
    "support:manage",
    "trust:configure",
    "trust:read",
    "trust:recalculate",
    "trust:review",
    "users:manage",
    "users:read",
    "users:sessions:revoke",
  ],
  ADMIN: [
    "admin:access",
    "admin:moderate",
    "audit:read",
    "broadcasts:create",
    "conversation:read:participant",
    "deal:transition:participant",
    "deals:review",
    "deal:view:participant",
    "messages:moderate",
    "opportunity:create",
    "opportunity:moderate",
    "opportunity:update:own",
    "policies:manage",
    "proposal:create",
    "proposal:decide:received",
    "reports:review",
    "review:create:eligible",
    "settings:manage",
    "support:manage",
    "users:manage",
    "users:read",
    "users:sessions:revoke",
  ],
  CLIENT: [
    ...memberDealCapabilities,
    "conversation:read:participant",
    "opportunity:create",
    "opportunity:update:own",
  ],
  FOUNDER: [
    ...memberDealCapabilities,
    "opportunity:create",
    "opportunity:update:own",
    "conversation:read:participant",
  ],
  FREELANCER: [...memberDealCapabilities, "conversation:read:participant"],
  INVESTOR: [...memberDealCapabilities, "conversation:read:participant"],
  MEMBER: [...memberDealCapabilities],
  PROPERTY_OWNER: [
    ...memberDealCapabilities,
    "opportunity:create",
    "opportunity:update:own",
    "conversation:read:participant",
  ],
  INTERNAL_TESTER: ["internal:tester"],
};

export function getCapabilities(roles: RoleName[]) {
  return new Set(roles.flatMap((role) => capabilitiesByRole[role] ?? []));
}

export function hasCapability(roles: RoleName[], capability: Capability) {
  return getCapabilities(roles).has(capability);
}

export function normalizeRole(
  value: FormDataEntryValue | string,
): RoleName | null {
  const normalized = String(value).toUpperCase().replaceAll(" ", "_");
  return normalized in roleLabels ? (normalized as RoleName) : null;
}
