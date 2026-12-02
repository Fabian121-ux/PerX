import { describe, expect, it } from "vitest";

import { hasCapability, type RoleName, type Capability } from "@/lib/permissions/capabilities";

describe("capabilities", () => {
  it("allows one account to hold multiple roles", () => {
    expect(hasCapability(["CLIENT", "FREELANCER"], "opportunity:create")).toBe(true);
    expect(hasCapability(["CLIENT", "FREELANCER"], "proposal:create")).toBe(true);
  });

  it("does not grant admin capabilities to ordinary roles", () => {
    expect(hasCapability(["CLIENT"], "admin:access")).toBe(false);
  });

  it("keeps MEMBER without publishing or administrator privileges", () => {
    expect(hasCapability(["MEMBER"], "admin:access")).toBe(false);
    expect(hasCapability(["MEMBER"], "opportunity:create")).toBe(false);
    expect(hasCapability(["MEMBER"], "users:manage")).toBe(false);
    expect(hasCapability(["MEMBER"], "deals:review")).toBe(false);
  });
  it("allows all standard membership roles to participate in eligible Deals", () => {
    const roles: RoleName[] = ["MEMBER", "CLIENT", "FOUNDER", "FREELANCER", "INVESTOR", "PROPERTY_OWNER"];
    const permissions: Capability[] = ["proposal:create", "proposal:decide:received", "deal:view:participant", "deal:transition:participant", "review:create:eligible"];
    for (const role of roles) {
      for (const permission of permissions) {
        expect(hasCapability([role], permission), `${role}: ${permission}`).toBe(true);
      }
      expect(hasCapability([role], "admin:access")).toBe(false);
    }
  });

  it("does not grant Deal capabilities to an empty role set or a tester-only role", () => {
    expect(hasCapability([], "proposal:create")).toBe(false);
    expect(hasCapability(["INTERNAL_TESTER"], "proposal:create")).toBe(false);
  });
});
