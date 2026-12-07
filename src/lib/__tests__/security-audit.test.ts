import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import {
  resolveAuthorizedTenantId,
  signSessionToken,
  verifySessionToken,
} from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { seatWalkInGuest } from "@/lib/services/host";
import { ingestExternalOrder } from "@/lib/services/orders";
import { assignWaiterToTable, addItemsToExistingOrder } from "@/lib/services/waiter";
import { getNavigationForRole } from "@/lib/navigation";
import { DEFAULT_MANAGER_PERMISSIONS } from "@/lib/rbac";

describe("RMS Production Security, Role & Multi-Tenant Isolation Audit", () => {
  let tenantAId = "";
  let tenantBId = "";
  let waiterA1Id = "";
  let waiterA2Id = "";
  let waiterB1Id = "";
  let tableA1Id = "";
  let menuAId = "";

  beforeAll(async () => {
    const stamp = Date.now();
    const [tenantA, tenantB] = await Promise.all([
      prisma.tenant.create({
        data: {
          name: "Security Cafe A",
          slug: `sec-a-${stamp}`,
          currency: "INR",
          currencySymbol: "₹",
          countryCode: "IN",
          timezone: "Asia/Kolkata",
          address: "100 Alpha St",
          mapsUrl: "https://maps.google.com/?q=a",
          googleReviewUrl: "https://g.page/r/a/review",
          settings: { create: {} },
        },
      }),
      prisma.tenant.create({
        data: {
          name: "Security Bistro B",
          slug: `sec-b-${stamp}`,
          currency: "SGD",
          currencySymbol: "$",
          countryCode: "SG",
          timezone: "Asia/Singapore",
          address: "200 Beta St",
          mapsUrl: "https://maps.google.com/?q=b",
          googleReviewUrl: "https://g.page/r/b/review",
          settings: { create: {} },
        },
      }),
    ]);

    tenantAId = tenantA.id;
    tenantBId = tenantB.id;

    const [w1, w2, wb, t1, menu] = await Promise.all([
      prisma.user.create({
        data: {
          tenantId: tenantAId,
          employeeCode: `EMP-SA1-${stamp}`,
          email: `waiter-a1-${stamp}@test.local`,
          name: "Waiter A1",
          passwordHash: "hash",
          role: "WAITER",
        },
      }),
      prisma.user.create({
        data: {
          tenantId: tenantAId,
          employeeCode: `EMP-SA2-${stamp}`,
          email: `waiter-a2-${stamp}@test.local`,
          name: "Waiter A2",
          passwordHash: "hash",
          role: "WAITER",
        },
      }),
      prisma.user.create({
        data: {
          tenantId: tenantBId,
          employeeCode: `EMP-SB1-${stamp}`,
          email: `waiter-b1-${stamp}@test.local`,
          name: "Waiter B1",
          passwordHash: "hash",
          role: "WAITER",
        },
      }),
      prisma.floorTable.create({
        data: {
          tenantId: tenantAId,
          code: "T1",
          zone: "INDOOR",
          capacity: 4,
          status: "AVAILABLE",
        },
      }),
      prisma.menuItem.create({
        data: {
          tenantId: tenantAId,
          name: "Signature Truffle Pasta",
          category: "Mains",
          price: 650,
          isAvailable: true,
        },
      }),
    ]);

    waiterA1Id = w1.id;
    waiterA2Id = w2.id;
    waiterB1Id = wb.id;
    tableA1Id = t1.id;
    menuAId = menu.id;
  });

  afterAll(async () => {
    if (tenantAId) await prisma.tenant.delete({ where: { id: tenantAId } }).catch(() => {});
    if (tenantBId) await prisma.tenant.delete({ where: { id: tenantBId } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("rejects expired and forged session tokens deterministically", () => {
    const expiredToken = signSessionToken(
      {
        userId: waiterA1Id,
        homeTenantId: tenantAId,
        activeTenantId: tenantAId,
        role: "WAITER",
        name: "Waiter A1",
        email: "w1@test.local",
      },
      -1, // already expired
    );
    expect(verifySessionToken(expiredToken)).toBeNull();

    const validToken = signSessionToken({
      userId: waiterA1Id,
      homeTenantId: tenantAId,
      activeTenantId: tenantAId,
      role: "WAITER",
      name: "Waiter A1",
      email: "w1@test.local",
    });
    const parts = validToken.split(".");
    const decoded = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    decoded.role = "SUPER_ADMIN";
    const tamperedToken = `${Buffer.from(JSON.stringify(decoded)).toString("base64url")}.${parts[1]}`;
    expect(verifySessionToken(tamperedToken)).toBeNull();
  });

  it("prevents cross-tenant waiter assignment and cross-tenant menu item injection", async () => {
    await expect(
      seatWalkInGuest({
        tenantId: tenantAId,
        guestName: "Cross Tenant Attempt",
        guestPhone: "+91 90000 12345",
        partySize: 2,
        floorTableId: tableA1Id,
        waiterUserId: waiterB1Id, // Waiter belongs to Tenant B!
        actorUserId: waiterA1Id,
      }),
    ).rejects.toThrow("does not belong to this restaurant");

    await expect(
      ingestExternalOrder({
        tenantId: tenantBId,
        channel: "WAITER_POS",
        customerName: "Cross Menu",
        customerPhone: "DINE_IN",
        items: [{ menuItemId: menuAId, itemName: "Truffle", quantity: 1, unitPrice: 1 }],
      }),
    ).rejects.toThrow("does not belong to this venue");
  });

  it("enforces authoritative DB pricing even if client submits lower unitPrice", async () => {
    await assignWaiterToTable({
      tenantId: tenantAId,
      floorTableId: tableA1Id,
      waiterUserId: waiterA1Id,
      guestCount: 2,
    });

    const order = await ingestExternalOrder({
      tenantId: tenantAId,
      channel: "WAITER_POS",
      floorTableId: tableA1Id,
      waiterUserId: waiterA1Id,
      customerName: "Table T1",
      customerPhone: "DINE_IN",
      fulfillmentType: "DINE_IN",
      items: [{ menuItemId: menuAId, itemName: "Tampered", quantity: 2, unitPrice: 0.01 }],
    });

    expect(order.subtotal).toBe(1300); // 2 * 650 from DB, NOT 0.02
    const updated = await addItemsToExistingOrder({
      tenantId: tenantAId,
      orderId: order.id,
      actorUserId: waiterA1Id,
      items: [{ menuItemId: menuAId, itemName: "Tampered", quantity: 1, unitPrice: 1 }],
    });
    expect(updated.subtotal).toBe(1950); // 3 * 650 from DB

    // Verify table ownership remains locked to Waiter A1 (not Waiter A2)
    const tableRecord = await prisma.floorTable.findUnique({ where: { id: tableA1Id } });
    expect(tableRecord?.assignedWaiterId).toBe(waiterA1Id);
    expect(tableRecord?.assignedWaiterId).not.toBe(waiterA2Id);
  });

  it("prevents role escalation via tenantId tampering or client navigation tampering", () => {
    expect(
      resolveAuthorizedTenantId(
        {
          userId: waiterA1Id,
          homeTenantId: tenantAId,
          activeTenantId: tenantBId,
          role: "WAITER",
          name: "W1",
          email: "w1@test.local",
          exp: Date.now() + 60_000,
        },
        [tenantAId],
      ),
    ).toBe(tenantAId);

    const waiterLabels = getNavigationForRole("WAITER", DEFAULT_MANAGER_PERMISSIONS).flatMap((g) =>
      g.items.map((i) => i.label),
    );
    expect(waiterLabels).not.toContain("Stock & Suppliers");
    expect(waiterLabels).not.toContain("Employees");
    expect(waiterLabels).not.toContain("SaaS Dashboard");
  });

  it("enforces auth rate limiting when threshold is exceeded", () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 60_000);
    expect(blocked.allowed).toBe(false);
  });
});
