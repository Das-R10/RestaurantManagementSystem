import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";
import { ensureDemoUser, preserveExistingTenant, runSeed } from "../../../prisma/seed";

let activeCookieToken: string | undefined;

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === SESSION_COOKIE_NAME && activeCookieToken ? { value: activeCookieToken } : undefined,
  })),
}));

import { requireApiAuth } from "@/lib/tenant";
import { GET as getEmployees, POST as postEmployees } from "@/app/api/employees/route";
import { POST as postDevices } from "@/app/api/devices/route";
import { POST as postAttendance } from "@/app/api/attendance/route";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { POST as postSwitchTenant } from "@/app/api/auth/switch-tenant/route";
import { POST as postOnboarding } from "@/app/api/onboarding/route";

function jsonReq(url: string, body: unknown, ipSuffix = "10"): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": `10.99.0.${ipSuffix}`,
    },
    body: JSON.stringify(body),
  });
}

describe("Multi-Tenant Authorization, Role Isolation & Safe Seed", () => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const createdTenantIds: string[] = [];

  let tenantAId = "";
  let tenantBId = "";
  let tenantCId = "";

  let ownerAId = "";
  let managerAId = "";
  let waiterAId = "";
  let superAdminInAId = "";
  let membershipOwnerWaiterId = "";
  let ownerBId = "";
  let legacyUserNoHomeMembershipId = "";
  let deviceAId = "";
  let deviceSAId = "";

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash("TestPass123!", 6);

    const [tA, tB, tC] = await Promise.all([
      prisma.tenant.create({
        data: {
          name: "Test Tenant A",
          slug: `mt-a-${stamp}`,
          currency: "INR",
          currencySymbol: "₹",
          timezone: "Asia/Kolkata",
          address: "1 Test St",
          mapsUrl: "https://maps.google.com/?q=1",
          googleReviewUrl: "https://g.page/r/1/review",
          settings: { create: {} },
        },
      }),
      prisma.tenant.create({
        data: {
          name: "Test Tenant B",
          slug: `mt-b-${stamp}`,
          currency: "USD",
          currencySymbol: "$",
          timezone: "Asia/Singapore",
          address: "2 Test St",
          mapsUrl: "https://maps.google.com/?q=2",
          googleReviewUrl: "https://g.page/r/2/review",
          settings: { create: {} },
        },
      }),
      prisma.tenant.create({
        data: {
          name: "Test Tenant C",
          slug: `mt-c-${stamp}`,
          currency: "USD",
          currencySymbol: "$",
          timezone: "UTC",
          address: "3 Test St",
          mapsUrl: "https://maps.google.com/?q=3",
          googleReviewUrl: "https://g.page/r/3/review",
          settings: { create: {} },
        },
      }),
    ]);

    tenantAId = tA.id;
    tenantBId = tB.id;
    tenantCId = tC.id;
    createdTenantIds.push(tenantAId, tenantBId, tenantCId);

    const [ownerA, managerA, waiterA, superAdmin, membershipOwner, ownerB, legacyUser] =
      await Promise.all([
        prisma.user.create({
          data: {
            tenantId: tenantAId,
            employeeCode: `OWN-A-${stamp}`,
            email: `owner-a-${stamp}@test.local`,
            name: "Owner A",
            passwordHash,
            role: "OWNER",
            memberships: {
              create: { tenantId: tenantAId, role: "OWNER", isDefault: true, isActive: true },
            },
          },
        }),
        prisma.user.create({
          data: {
            tenantId: tenantAId,
            employeeCode: `MGR-A-${stamp}`,
            email: `manager-a-${stamp}@test.local`,
            name: "Manager A",
            passwordHash,
            role: "MANAGER",
            memberships: {
              create: { tenantId: tenantAId, role: "MANAGER", isDefault: true, isActive: true },
            },
          },
        }),
        // Waiter A has homeTenant=A, plus secondary TenantMembership in Tenant B
        prisma.user.create({
          data: {
            tenantId: tenantAId,
            employeeCode: `WTR-A-${stamp}`,
            email: `waiter-a-${stamp}@test.local`,
            name: "Waiter A",
            passwordHash,
            role: "WAITER",
            profile: {
              create: {
                tenantId: tenantAId,
                phone: "+91 90000 00001",
                maxDiscountPct: 5,
              },
            },
            memberships: {
              create: [
                { tenantId: tenantAId, role: "WAITER", isDefault: true, isActive: true },
                { tenantId: tenantBId, role: "WAITER", isDefault: false, isActive: true },
              ],
            },
          },
        }),
        // SUPER_ADMIN housed in Tenant A (no TenantMembership needed)
        prisma.user.create({
          data: {
            tenantId: tenantAId,
            employeeCode: `SA-${stamp}`,
            email: `superadmin-${stamp}@test.local`,
            name: "Platform SA",
            passwordHash,
            role: "SUPER_ADMIN",
          },
        }),
        // User whose global User.role is WAITER, but TenantMembership.role in Tenant A is OWNER
        prisma.user.create({
          data: {
            tenantId: tenantAId,
            employeeCode: `MEMOWN-${stamp}`,
            email: `mem-owner-${stamp}@test.local`,
            name: "Membership Owner",
            passwordHash,
            role: "WAITER",
            memberships: {
              create: { tenantId: tenantAId, role: "OWNER", isDefault: true, isActive: true },
            },
          },
        }),
        prisma.user.create({
          data: {
            tenantId: tenantBId,
            employeeCode: `OWN-B-${stamp}`,
            email: `owner-b-${stamp}@test.local`,
            name: "Owner B",
            passwordHash,
            role: "OWNER",
            memberships: {
              create: { tenantId: tenantBId, role: "OWNER", isDefault: true, isActive: true },
            },
          },
        }),
        // Legacy/pre-fix user with home tenant A, NO home TenantMembership row, and secondary non-default membership on B
        prisma.user.create({
          data: {
            tenantId: tenantAId,
            employeeCode: `LEG-${stamp}`,
            email: `legacy-${stamp}@test.local`,
            name: "Legacy Owner",
            passwordHash,
            role: "OWNER",
            memberships: {
              create: { tenantId: tenantBId, role: "MANAGER", isDefault: false, isActive: true },
            },
          },
        }),
      ]);

    ownerAId = ownerA.id;
    managerAId = managerA.id;
    waiterAId = waiterA.id;
    superAdminInAId = superAdmin.id;
    membershipOwnerWaiterId = membershipOwner.id;
    ownerBId = ownerB.id;
    legacyUserNoHomeMembershipId = legacyUser.id;

    const [devA, devSA] = await Promise.all([
      prisma.deviceRegistration.create({
        data: {
          tenantId: tenantBId,
          userId: waiterAId,
          deviceName: "Waiter B Terminal",
          platform: "Web",
          roleView: "WAITER",
          sessionVersion: 1,
        },
      }),
      prisma.deviceRegistration.create({
        data: {
          tenantId: tenantAId,
          userId: superAdminInAId,
          deviceName: "SA Console",
          platform: "Web",
          roleView: "SUPER_ADMIN",
          sessionVersion: 1,
        },
      }),
    ]);
    deviceAId = devA.id;
    deviceSAId = devSA.id;
  }, 60_000);

  beforeEach(() => {
    activeCookieToken = undefined;
  });

  afterAll(async () => {
    for (const id of createdTenantIds.reverse()) {
      await prisma.tenant.delete({ where: { id } }).catch(() => {});
    }
    await prisma.$disconnect();
  }, 60_000);

  function setSessionFor(params: {
    userId: string;
    homeTenantId: string;
    activeTenantId: string;
    role: "SUPER_ADMIN" | "OWNER" | "MANAGER" | "WAITER" | "KITCHEN_STAFF" | "HOST";
    email?: string;
    name?: string;
  }) {
    activeCookieToken = signSessionToken({
      userId: params.userId,
      homeTenantId: params.homeTenantId,
      activeTenantId: params.activeTenantId,
      role: params.role,
      name: params.name ?? "Test User",
      email: params.email ?? "test@test.local",
      sessionVersion: 1,
    });
  }

  it("blocks cross-tenant employee modifications (password, reset token, deactivation, profile, sessions)", async () => {
    // Owner B manages Tenant B, and Waiter A has a secondary membership in Tenant B while homeTenantId is Tenant A.
    setSessionFor({
      userId: ownerBId,
      homeTenantId: tenantBId,
      activeTenantId: tenantBId,
      role: "OWNER",
    });

    const beforeWaiter = await prisma.user.findUniqueOrThrow({ where: { id: waiterAId } });

    const forcePassRes = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "FORCE_SET_PASSWORD",
        userId: waiterAId,
        newPassword: "HijackedPassword99",
      }),
    );
    expect(forcePassRes.status).toBe(403);

    const resetTokenRes = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "ISSUE_RESET_TOKEN",
        userId: waiterAId,
      }),
    );
    expect(resetTokenRes.status).toBe(403);

    const deactivateRes = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "TOGGLE_ACTIVE",
        userId: waiterAId,
        isActive: false,
      }),
    );
    expect(deactivateRes.status).toBe(403);

    const updateProfileRes = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "UPDATE_EMPLOYEE",
        userId: waiterAId,
        name: "Tampered Name",
        role: "MANAGER",
        phone: "+91 00000 00000",
        maxDiscountPct: 50,
        canMergeTables: true,
        canProcessRefunds: true,
        canReopenKds: true,
      }),
    );
    expect(updateProfileRes.status).toBe(403);

    const revokeSessionsRes = await postDevices(
      jsonReq("http://localhost/api/devices", {
        action: "REVOKE_ALL_USER_SESSIONS",
        targetUserId: waiterAId,
      }),
    );
    expect(revokeSessionsRes.status).toBe(403);

    const revokeDeviceRes = await postDevices(
      jsonReq("http://localhost/api/devices", {
        action: "REVOKE_DEVICE",
        deviceId: deviceAId,
      }),
    );
    expect(revokeDeviceRes.status).toBe(403);

    const afterWaiter = await prisma.user.findUniqueOrThrow({ where: { id: waiterAId } });
    expect(afterWaiter.passwordHash).toBe(beforeWaiter.passwordHash);
    expect(afterWaiter.passwordResetTokenHash).toBeNull();
    expect(afterWaiter.isActive).toBe(true);
    expect(afterWaiter.name).toBe("Waiter A");
    expect(afterWaiter.sessionVersion).toBe(beforeWaiter.sessionVersion);
  }, 60_000);

  it("strictly protects SUPER_ADMIN and membership-level OWNER accounts from tenant OWNER/MANAGER", async () => {
    setSessionFor({
      userId: ownerAId,
      homeTenantId: tenantAId,
      activeTenantId: tenantAId,
      role: "OWNER",
    });

    // GET /api/employees hides SUPER_ADMIN from tenant OWNER
    const listRes = await getEmployees();
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { data: { employees: Array<{ id: string }> } };
    expect(listJson.data.employees.some((e) => e.id === superAdminInAId)).toBe(false);

    // Tenant OWNER cannot reset password, deactivate, update, revoke device/sessions, or clock attendance for SUPER_ADMIN
    const saPassRes = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "FORCE_SET_PASSWORD",
        userId: superAdminInAId,
        newPassword: "TakeoverPassword123",
      }),
    );
    expect(saPassRes.status).toBe(403);

    const saResetRes = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "ISSUE_RESET_TOKEN",
        userId: superAdminInAId,
      }),
    );
    expect(saResetRes.status).toBe(403);

    const saDeactivateRes = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "TOGGLE_ACTIVE",
        userId: superAdminInAId,
        isActive: false,
      }),
    );
    expect(saDeactivateRes.status).toBe(403);

    const saSessionRes = await postDevices(
      jsonReq("http://localhost/api/devices", {
        action: "REVOKE_ALL_USER_SESSIONS",
        targetUserId: superAdminInAId,
      }),
    );
    expect(saSessionRes.status).toBe(403);

    const saDeviceRes = await postDevices(
      jsonReq("http://localhost/api/devices", {
        action: "REVOKE_DEVICE",
        deviceId: deviceSAId,
      }),
    );
    expect(saDeviceRes.status).toBe(403);

    const saAttendanceRes = await postAttendance(
      jsonReq("http://localhost/api/attendance", {
        action: "CLOCK_IN",
        targetUserId: superAdminInAId,
      }),
    );
    expect(saAttendanceRes.status).toBe(403);

    // Manager A cannot reset password or deactivate an employee whose TenantMembership role is OWNER (even if User.role is WAITER)
    setSessionFor({
      userId: managerAId,
      homeTenantId: tenantAId,
      activeTenantId: tenantAId,
      role: "MANAGER",
    });

    const mgrOnMemOwnerPass = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "FORCE_SET_PASSWORD",
        userId: membershipOwnerWaiterId,
        newPassword: "ManagerOverride123",
      }),
    );
    expect(mgrOnMemOwnerPass.status).toBe(403);

    const mgrOnMemOwnerDeactivate = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "TOGGLE_ACTIVE",
        userId: membershipOwnerWaiterId,
        isActive: false,
      }),
    );
    expect(mgrOnMemOwnerDeactivate.status).toBe(403);

    // Owner A CAN deactivate & reset password for Waiter A inside shared home tenant A
    setSessionFor({
      userId: ownerAId,
      homeTenantId: tenantAId,
      activeTenantId: tenantAId,
      role: "OWNER",
    });

    const ownResetWaiter = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "ISSUE_RESET_TOKEN",
        userId: waiterAId,
      }),
    );
    expect(ownResetWaiter.status).toBe(200);

    const ownDeactivateWaiter = await postEmployees(
      jsonReq("http://localhost/api/employees", {
        action: "TOGGLE_ACTIVE",
        userId: waiterAId,
        isActive: false,
      }),
    );
    expect(ownDeactivateWaiter.status).toBe(200);

    // Restore active state for subsequent tests
    await prisma.user.update({ where: { id: waiterAId }, data: { isActive: true, sessionVersion: 1 } });
    await prisma.tenantMembership.updateMany({
      where: { userId: waiterAId, tenantId: tenantAId },
      data: { isActive: true },
    });
  }, 60_000);

  it("enforces server-side tenant switching, home tenant access after login, and default membership on onboarding", async () => {
    // 1. Legacy user without an explicit home TenantMembership still lands on home tenant A on login and keeps A in authorizedBranches
    const loginRes = await postLogin(
      jsonReq(
        "http://localhost/api/auth/login",
        {
          email: `legacy-${stamp}@test.local`,
          password: "TestPass123!",
        },
        "21",
      ),
    );
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { data: { tenantId: string; role: string } };
    expect(loginJson.data.tenantId).toBe(tenantAId);
    expect(loginJson.data.role).toBe("OWNER");

    setSessionFor({
      userId: legacyUserNoHomeMembershipId,
      homeTenantId: tenantAId,
      activeTenantId: tenantBId, // switched to secondary branch B
      role: "MANAGER",
    });

    const authB = await requireApiAuth();
    expect(authB.ok).toBe(true);
    if (authB.ok) {
      expect(authB.ctx.tenantId).toBe(tenantBId);
      expect(authB.ctx.role).toBe("MANAGER");
      const branchIds = authB.ctx.authorizedBranches.map((b) => b.id);
      expect(branchIds).toContain(tenantAId);
      expect(branchIds).toContain(tenantBId);
    }

    // Switch back from B -> A succeeds even without a home TenantMembership row
    const switchToA = await postSwitchTenant(
      jsonReq("http://localhost/api/auth/switch-tenant", { tenantId: tenantAId }),
    );
    expect(switchToA.status).toBe(200);
    const switchAJson = (await switchToA.json()) as { data: { tenantId: string; role: string } };
    expect(switchAJson.data.tenantId).toBe(tenantAId);
    expect(switchAJson.data.role).toBe("OWNER");

    // Switching to unauthorized Tenant C is rejected with 403
    const switchToC = await postSwitchTenant(
      jsonReq("http://localhost/api/auth/switch-tenant", { tenantId: tenantCId }),
    );
    expect(switchToC.status).toBe(403);

    // Explicitly deactivating Tenant B membership blocks switching into Tenant B with 403
    await prisma.tenantMembership.update({
      where: { userId_tenantId: { userId: legacyUserNoHomeMembershipId, tenantId: tenantBId } },
      data: { isActive: false },
    });
    setSessionFor({
      userId: legacyUserNoHomeMembershipId,
      homeTenantId: tenantAId,
      activeTenantId: tenantAId,
      role: "OWNER",
    });
    const switchToRevokedB = await postSwitchTenant(
      jsonReq("http://localhost/api/auth/switch-tenant", { tenantId: tenantBId }),
    );
    expect(switchToRevokedB.status).toBe(403);

    // 2. Onboarding creates the home TenantMembership automatically
    const onboardRes = await postOnboarding(
      jsonReq(
        "http://localhost/api/onboarding",
        {
          venueName: `Onboard Test ${stamp}`,
          venueType: "CAFE",
          currency: "USD",
          currencySymbol: "$",
          timezone: "UTC",
          address: "42 Onboard Way",
          mapsUrl: "https://maps.google.com/?q=42",
          googleReviewUrl: "https://g.page/r/42/review",
          ownerName: "Onboard Owner",
          ownerEmail: `onboard-${stamp}@test.local`,
          ownerPassword: "OnboardPass123",
          tableCount: 4,
          enabledChannels: ["DIRECT_WEB"],
          whatsappMode: "SANDBOX",
          sampleItemName: "House Espresso",
          sampleItemPrice: 5,
          supplierName: "Roast Co",
          supplierPhone: "+1 555 0100",
        },
        "22",
      ),
    );
    expect(onboardRes.status).toBe(200);
    const onboardJson = (await onboardRes.json()) as { data: { tenant: { id: string }; owner: { id: string } } };
    const onboardTenantId = onboardJson.data.tenant.id;
    createdTenantIds.push(onboardTenantId);

    const homeMembership = await prisma.tenantMembership.findUnique({
      where: {
        userId_tenantId: {
          userId: onboardJson.data.owner.id,
          tenantId: onboardTenantId,
        },
      },
    });
    expect(homeMembership).not.toBeNull();
    expect(homeMembership?.isDefault).toBe(true);
    expect(homeMembership?.isActive).toBe(true);
    expect(homeMembership?.role).toBe("OWNER");
  }, 60_000);

  it("handles duplicate demo users, external email collisions, SUPER_ADMIN exclusions, idempotent reruns, and failed-seed rollback", async () => {
    const hash = await bcrypt.hash("demo1234", 6);
    const extEmail = `ext-coll-${stamp}@test.local`;

    // External user in Tenant A
    const extUser = await prisma.user.create({
      data: {
        tenantId: tenantAId,
        employeeCode: `EXT-A-${stamp}`,
        email: extEmail,
        name: "External User A",
        passwordHash: hash,
        role: "OWNER",
      },
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // Case 1: Mixed-case email colliding with external tenant A user must NOT attach a TenantMembership to Tenant B
      const skippedExt = await ensureDemoUser(prisma, tenantBId, hash, {
        employeeCode: `EXT-B-${stamp}`,
        email: extEmail.toUpperCase(),
        name: "Colliding Demo",
        role: "OWNER",
        maxDiscountPct: 50,
        canMergeTables: true,
        canProcessRefunds: true,
        canReopenKds: true,
      });
      expect(skippedExt).toBeNull();

      const extMembershipOnB = await prisma.tenantMembership.findUnique({
        where: { userId_tenantId: { userId: extUser.id, tenantId: tenantBId } },
      });
      expect(extMembershipOnB).toBeNull();

      // Case 2: employeeCode already owned by another user in Tenant B must skip cleanly
      const skippedCode = await ensureDemoUser(prisma, tenantBId, hash, {
        employeeCode: `OWN-B-${stamp}`,
        email: `fresh-unused-${stamp}@test.local`,
        name: "Code Collision User",
        role: "WAITER",
        maxDiscountPct: 5,
        canMergeTables: false,
        canProcessRefunds: false,
        canReopenKds: false,
      });
      expect(skippedCode).toBeNull();

      // Case 3: Fresh SUPER_ADMIN gets NO TenantMembership row
      const saCreated = await ensureDemoUser(prisma, tenantBId, hash, {
        employeeCode: `SA-DEMO-${stamp}`,
        email: `sa-demo-${stamp}@test.local`,
        name: "Demo SA",
        role: "SUPER_ADMIN",
        maxDiscountPct: 50,
        canMergeTables: true,
        canProcessRefunds: true,
        canReopenKds: true,
      });
      expect(saCreated).not.toBeNull();
      const saMemberships = await prisma.tenantMembership.findMany({
        where: { userId: saCreated!.id },
      });
      expect(saMemberships).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
    }

    // Case 4: Failed fresh-tenant seed rolls back cleanly, then retry succeeds with zero duplicates
    const seedBrewSlug = `seed-brew-${stamp}`;
    const seedRasaSlug = `seed-rasa-${stamp}`;

    await expect(
      runSeed(prisma, {
        brewSlug: seedBrewSlug,
        rasaSlug: seedRasaSlug,
        afterBrewSeeded: async () => {
          throw new Error("Simulated mid-seed crash");
        },
      }),
    ).rejects.toThrow("Simulated mid-seed crash");

    const afterFailureBrew = await prisma.tenant.findUnique({ where: { slug: seedBrewSlug } });
    expect(afterFailureBrew).toBeNull();

    // Retry succeeds atomically
    const firstRun = await runSeed(prisma, {
      brewSlug: seedBrewSlug,
      rasaSlug: seedRasaSlug,
    });
    createdTenantIds.push(firstRun.brew.id, firstRun.rasa.id);
    expect(firstRun.reusedBrew).toBe(false);
    expect(firstRun.reusedRasa).toBe(false);

    // Customize TenantSettings and delete a membership on the existing tenant to verify non-destructive rerun
    await prisma.tenantSettings.update({
      where: { tenantId: firstRun.brew.id },
      data: { dipThresholdPct: 42 },
    });
    const tableCountBefore = await prisma.floorTable.count({ where: { tenantId: firstRun.brew.id } });
    const orderCountBefore = await prisma.order.count({ where: { tenantId: firstRun.brew.id } });
    const membershipCountBefore = await prisma.tenantMembership.count({ where: { tenantId: firstRun.brew.id } });

    // Simulate deleted membership/user preservation: delete one membership & one non-owner user if present
    const userCountBefore = await prisma.user.count({ where: { tenantId: firstRun.brew.id } });
    if (membershipCountBefore > 0) {
      const sampleMembership = await prisma.tenantMembership.findFirstOrThrow({
        where: { tenantId: firstRun.brew.id },
      });
      await prisma.tenantMembership.delete({ where: { id: sampleMembership.id } });
    }
    if (userCountBefore > 0) {
      const sampleUser = await prisma.user.findFirstOrThrow({
        where: { tenantId: firstRun.brew.id },
      });
      await prisma.user.delete({ where: { id: sampleUser.id } });
    }
    const membershipsAfterDelete = await prisma.tenantMembership.count({
      where: { tenantId: firstRun.brew.id },
    });
    const usersAfterDelete = await prisma.user.count({
      where: { tenantId: firstRun.brew.id },
    });

    const secondRun = await runSeed(prisma, {
      brewSlug: seedBrewSlug,
      rasaSlug: seedRasaSlug,
    });
    expect(secondRun.reusedBrew).toBe(true);
    expect(secondRun.reusedRasa).toBe(true);

    // Settings, operational data, and deleted users/memberships are all preserved untouched
    const settingsAfter = await prisma.tenantSettings.findUnique({
      where: { tenantId: firstRun.brew.id },
    });
    expect(settingsAfter?.dipThresholdPct).toBe(42);
    expect(await prisma.floorTable.count({ where: { tenantId: firstRun.brew.id } })).toBe(tableCountBefore);
    expect(await prisma.order.count({ where: { tenantId: firstRun.brew.id } })).toBe(orderCountBefore);
    expect(await prisma.tenantMembership.count({ where: { tenantId: firstRun.brew.id } })).toBe(
      membershipsAfterDelete,
    );
    expect(await prisma.user.count({ where: { tenantId: firstRun.brew.id } })).toBe(usersAfterDelete);

    // Calling preserveExistingTenant creates defaults only if settings row was absent
    await preserveExistingTenant(prisma, tenantCId, {
      autopilotEnabled: true,
      autoConfirmReservations: true,
      autoBackfillWaitlist: true,
      autoRoutePositiveReviews: true,
      autoSendDipPromos: false,
      autoCreateDraftPOs: true,
      autoFillSickCalls: true,
      keepPublicReviewLinkVisible: true,
      preBookingPingHours: 2,
      noShowGraceMinutes: 45,
      reviewCheckInHour: 9,
      dipThresholdPct: 25,
      tableTurnoverMinutes: 90,
      serviceOpenHour: 8,
      serviceCloseHour: 23,
      peakDays: ["FRI", "SAT"],
      whatsappMode: "SANDBOX",
      enabledChannels: ["DIRECT_WEB"],
      webhookSecret: "whsec_test",
    });
  }, 120_000);
});
