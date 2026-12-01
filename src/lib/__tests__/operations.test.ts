import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { resolveAuthorizedTenantId, signSessionToken, verifySessionToken } from "@/lib/auth";
import {
  checkAvailability,
  claimWaitlistOffer,
  createReservation,
  processNoShowTimeoutAndBackfill,
} from "@/lib/services/reservations";
import { ingestExternalOrder } from "@/lib/services/orders";
import { deductBomForOrder } from "@/lib/services/inventory";
import { classifyReviewRoute, routeIncomingReview } from "@/lib/services/reviews";

describe("Restaurant AI Operations Deterministic Logic & Multi-Tenant Isolation", () => {
  let tenantAId = "";
  let tenantBId = "";
  let tableAId = "";
  let menuAId = "";
  let ingredientAId = "";

  beforeAll(async () => {
    const tenantA = await prisma.tenant.create({
      data: {
        name: "Test Cafe Alpha",
        slug: `test-alpha-${Date.now()}`,
        currency: "USD",
        currencySymbol: "$",
        timezone: "UTC",
        address: "100 Test St",
        mapsUrl: "https://maps.google.com/?q=alpha",
        googleReviewUrl: "https://g.page/r/alpha/review",
        settings: { create: { autoCreateDraftPOs: true, noShowGraceMinutes: 30 } },
      },
    });
    const tenantB = await prisma.tenant.create({
      data: {
        name: "Test Bistro Beta",
        slug: `test-beta-${Date.now()}`,
        currency: "INR",
        currencySymbol: "₹",
        timezone: "Asia/Kolkata",
        address: "200 Beta Rd",
        mapsUrl: "https://maps.google.com/?q=beta",
        googleReviewUrl: "https://g.page/r/beta/review",
        settings: { create: {} },
      },
    });
    tenantAId = tenantA.id;
    tenantBId = tenantB.id;

    const tableA = await prisma.floorTable.create({
      data: {
        tenantId: tenantAId,
        code: "TA1",
        zone: "INDOOR",
        capacity: 4,
      },
    });
    tableAId = tableA.id;

    const supplierA = await prisma.supplier.create({
      data: {
        tenantId: tenantAId,
        name: "Test Supplier A",
        contactName: "Sam",
        phone: "+15550001111",
      },
    });

    const ingA = await prisma.ingredient.create({
      data: {
        tenantId: tenantAId,
        supplierId: supplierA.id,
        name: "Test Chicken",
        unit: "kg",
        currentStock: 3.0,
        parLevel: 10.0,
        reorderThresholdPct: 25,
        packSize: 5,
        unitCost: 10,
      },
    });
    ingredientAId = ingA.id;

    const menuA = await prisma.menuItem.create({
      data: {
        tenantId: tenantAId,
        name: "Test Chicken Bowl",
        category: "Mains",
        price: 16,
      },
    });
    menuAId = menuA.id;

    await prisma.recipeBomItem.create({
      data: {
        tenantId: tenantAId,
        menuItemId: menuAId,
        ingredientId: ingredientAId,
        quantityPerUnit: 0.5, // 2 units = 1.0 kg deducted -> 2.0/10 = 20% < 25% -> triggers PO!
      },
    });
  });

  afterAll(async () => {
    if (tenantAId) await prisma.tenant.delete({ where: { id: tenantAId } }).catch(() => {});
    if (tenantBId) await prisma.tenant.delete({ where: { id: tenantBId } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("allocates best-fit table and prevents double-booking in overlapping windows", async () => {
    const slot = new Date(Date.now() + 24 * 60 * 60_000);
    const availBefore = await checkAvailability(tenantAId, slot, 4);
    expect(availBefore.available).toBe(true);
    expect(availBefore.bestFitTable?.id).toBe(tableAId);

    const first = await createReservation({
      tenantId: tenantAId,
      guestName: "Alice",
      guestPhone: "+15551110001",
      partySize: 4,
      reservationAt: slot,
      floorTableId: tableAId,
    });
    expect(first.status).toBe("CONFIRMED");

    // Overlapping 30 mins later on the same table must fail
    const overlapSlot = new Date(slot.getTime() + 30 * 60_000);
    await expect(
      createReservation({
        tenantId: tenantAId,
        guestName: "Bob",
        guestPhone: "+15551110002",
        partySize: 4,
        reservationAt: overlapSlot,
        floorTableId: tableAId,
      }),
    ).rejects.toThrow(/already booked/i);

    const availDuring = await checkAvailability(tenantAId, overlapSlot, 4);
    expect(availDuring.available).toBe(false);
  });

  it("releases no-reply reservation and cascades freed table to best-fit waitlist party", async () => {
    const table2 = await prisma.floorTable.create({
      data: { tenantId: tenantAId, code: "TA9", zone: "PATIO", capacity: 6 },
    });
    const slot = new Date(Date.now() + 3 * 60 * 60_000);
    const waitingRes = await prisma.reservation.create({
      data: {
        tenantId: tenantAId,
        floorTableId: table2.id,
        guestName: "NoShow Guest",
        guestPhone: "+15552220001",
        partySize: 6,
        reservationAt: slot,
        status: "WAITING_CONFIRM",
        pingSentAt: new Date(Date.now() - 45 * 60_000),
      },
    });

    const wl = await prisma.waitlistEntry.create({
      data: {
        tenantId: tenantAId,
        guestName: "Waitlist VIP",
        guestPhone: "+15552220009",
        partySize: 6,
        desiredTime: slot,
        status: "WAITING",
      },
    });

    const cascade = await processNoShowTimeoutAndBackfill(tenantAId, waitingRes.id);
    expect(cascade.processedCount).toBe(1);
    expect(cascade.results[0]?.waitlistOfferedTo).toBe("Waitlist VIP");

    const updatedRes = await prisma.reservation.findUnique({ where: { id: waitingRes.id } });
    expect(updatedRes?.status).toBe("NO_REPLY");

    const claimed = await claimWaitlistOffer(tenantAId, wl.id);
    expect(claimed.floorTableId).toBe(table2.id);
    expect(claimed.source).toBe("WAITLIST_BACKFILL");
  });

  it("deducts Recipe BOM stock on order and auto-drafts supplier PO below threshold", async () => {
    const order = await ingestExternalOrder({
      tenantId: tenantAId,
      channel: "DIRECT_WEB",
      customerName: "Order Tester",
      customerPhone: "+15553330001",
      items: [{ menuItemId: menuAId, itemName: "Test Chicken Bowl", quantity: 2, unitPrice: 16 }],
    });

    const deduction = await deductBomForOrder(tenantAId, order.id);
    expect(deduction.deducted).toBe(true);

    const ingAfter = await prisma.ingredient.findUnique({ where: { id: ingredientAId } });
    expect(ingAfter?.currentStock).toBe(2.0); // 3.0 - (2 * 0.5)

    const draftPo = await prisma.purchaseOrder.findFirst({
      where: { tenantId: tenantAId, status: "DRAFT" },
      include: { items: true },
    });
    expect(draftPo).not.toBeNull();
    expect(draftPo?.items[0]?.ingredientId).toBe(ingredientAId);
  });

  it("routes 4-5 star reviews to Google and 1-3 star reviews to private owner escalation", async () => {
    expect(classifyReviewRoute(5)).toEqual({
      sentiment: "POSITIVE",
      routeStatus: "ROUTED_TO_GOOGLE",
    });
    expect(classifyReviewRoute(3)).toEqual({
      sentiment: "NEGATIVE",
      routeStatus: "PRIVATE_ESCALATION",
    });

    const neg = await routeIncomingReview({
      tenantId: tenantAId,
      guestName: "Critical Diner",
      guestPhone: "+15554440001",
      rating: 2,
      comment: "Soup was cold",
    });
    expect(neg.routeStatus).toBe("PRIVATE_ESCALATION");

    const action = await prisma.actionItem.findFirst({
      where: { tenantId: tenantAId, targetEntityId: neg.id, status: "PENDING" },
    });
    expect(action).not.toBeNull();
    expect(action?.category).toBe("NEGATIVE_REVIEW");
  });

  it("enforces strict multi-tenant isolation in auth tokens and cross-tenant queries", async () => {
    // Even if a non-SUPER_ADMIN payload has activeTenantId set to tenantB, resolver pins homeTenantId
    const token = signSessionToken({
      userId: "user-1",
      homeTenantId: tenantAId,
      activeTenantId: tenantBId,
      role: "OWNER",
      name: "Owner A",
      email: "a@alpha.test",
    });
    const verified = verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(resolveAuthorizedTenantId(verified!)).toBe(tenantAId);

    // Tenant B query cannot read Tenant A's tables or reservations
    const crossTables = await prisma.floorTable.findMany({
      where: { tenantId: tenantBId, id: tableAId },
    });
    expect(crossTables).toHaveLength(0);
  });
});
