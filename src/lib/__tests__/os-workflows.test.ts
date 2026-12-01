import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { resolveAuthorizedTenantId, signSessionToken } from "@/lib/auth";
import {
  DEFAULT_MANAGER_PERMISSIONS,
  hasFeaturePermission,
  resolveDefaultWorkspace,
} from "@/lib/rbac";
import { canAccessBranchSwitcher, getNavigationForRole } from "@/lib/navigation";
import { ingestExternalOrder } from "@/lib/services/orders";
import { bumpOrReopenKitchenTicket, updateKitchenTicketItemStatus } from "@/lib/services/kds";
import { seatWalkInGuest } from "@/lib/services/host";
import { markTableCleaned, transferTable } from "@/lib/services/waiter";
import {
  ensureQrCodesForTenant,
  computeQrSignature,
  verifyTableQrToken,
  approvePendingQrOrder,
} from "@/lib/services/qr";
import {
  generateInvoiceForOrder,
  refundInvoicePayment,
  settleInvoicePayment,
} from "@/lib/services/billing";

describe("TableOps OS End-to-End Workflows, RBAC & Multi-Tenant Hardening", () => {
  let tenantAId = "";
  let tenantASlug = "";
  let tenantBId = "";
  let tableA1Id = "";
  let tableA2Id = "";
  let waiterUserId = "";
  let ownerUserId = "";

  beforeAll(async () => {
    const stamp = Date.now();
    const tenantA = await prisma.tenant.create({
      data: {
        name: "OS Verify Cafe A",
        slug: `os-alpha-${stamp}`,
        currency: "INR",
        currencySymbol: "₹",
        countryCode: "IN",
        timezone: "Asia/Kolkata",
        address: "100 Main Rd",
        mapsUrl: "https://maps.google.com/?q=a",
        googleReviewUrl: "https://g.page/r/a/review",
        settings: {
          create: { autoCreateDraftPOs: true, requireQrOrderApproval: false },
        },
      },
    });
    const tenantB = await prisma.tenant.create({
      data: {
        name: "OS Verify Bistro B",
        slug: `os-beta-${stamp}`,
        currency: "USD",
        currencySymbol: "$",
        countryCode: "SG",
        timezone: "Asia/Singapore",
        address: "200 Beta Rd",
        mapsUrl: "https://maps.google.com/?q=b",
        googleReviewUrl: "https://g.page/r/b/review",
        settings: { create: {} },
      },
    });
    tenantAId = tenantA.id;
    tenantASlug = tenantA.slug;
    tenantBId = tenantB.id;

    const ownerUser = await prisma.user.create({
      data: {
        tenantId: tenantAId,
        employeeCode: `EMP-OWN-${stamp}`,
        email: `owner-${stamp}@test.local`,
        name: "Owner Alpha",
        passwordHash: "hash",
        role: "OWNER",
      },
    });
    ownerUserId = ownerUser.id;

    const waiterUser = await prisma.user.create({
      data: {
        tenantId: tenantAId,
        employeeCode: `EMP-WTR-${stamp}`,
        email: `waiter-${stamp}@test.local`,
        name: "Waiter Alpha",
        passwordHash: "hash",
        role: "WAITER",
      },
    });
    waiterUserId = waiterUser.id;

    const t1 = await prisma.floorTable.create({
      data: { tenantId: tenantAId, code: "T1", zone: "INDOOR", capacity: 4 },
    });
    const t2 = await prisma.floorTable.create({
      data: { tenantId: tenantAId, code: "T2", zone: "PATIO", capacity: 4 },
    });
    tableA1Id = t1.id;
    tableA2Id = t2.id;

    const sup = await prisma.supplier.create({
      data: { tenantId: tenantAId, name: "Test Dairy", contactName: "Raj", phone: "+91 90000 00001" },
    });
    const paneer = await prisma.ingredient.create({
      data: {
        tenantId: tenantAId,
        supplierId: sup.id,
        name: "Fresh Paneer",
        unit: "kg",
        currentStock: 10,
        parLevel: 20,
        reorderThresholdPct: 25,
        packSize: 5,
        unitCost: 300,
      },
    });
    const butterChicken = await prisma.menuItem.create({
      data: { tenantId: tenantAId, name: "Paneer Bowl", category: "Mains", price: 400 },
    });
    await prisma.menuItem.create({
      data: { tenantId: tenantAId, name: "Cold Coffee", category: "Beverages", price: 180 },
    });
    await prisma.recipeBomItem.create({
      data: {
        tenantId: tenantAId,
        menuItemId: butterChicken.id,
        ingredientId: paneer.id,
        quantityPerUnit: 0.5,
      },
    });
  });

  afterAll(async () => {
    if (tenantAId) await prisma.tenant.delete({ where: { id: tenantAId } }).catch(() => {});
    if (tenantBId) await prisma.tenant.delete({ where: { id: tenantBId } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("maps 6 role landing routes, restricts waiter/kitchen/host, and enforces multi-branch isolation", () => {
    expect(resolveDefaultWorkspace("SUPER_ADMIN")).toBe("/super-admin");
    expect(resolveDefaultWorkspace("OWNER")).toBe("/");
    expect(resolveDefaultWorkspace("MANAGER")).toBe("/manager");
    expect(resolveDefaultWorkspace("WAITER")).toBe("/waiter");
    expect(resolveDefaultWorkspace("KITCHEN_STAFF")).toBe("/kds");
    expect(resolveDefaultWorkspace("HOST")).toBe("/host");

    expect(hasFeaturePermission("WAITER", DEFAULT_MANAGER_PERMISSIONS, "canViewRevenue")).toBe(false);
    expect(hasFeaturePermission("KITCHEN_STAFF", DEFAULT_MANAGER_PERMISSIONS, "canApprovePO")).toBe(false);
    expect(hasFeaturePermission("HOST", DEFAULT_MANAGER_PERMISSIONS, "canManageStaff")).toBe(false);
    expect(hasFeaturePermission("MANAGER", { ...DEFAULT_MANAGER_PERMISSIONS, canIssueRefunds: false }, "canIssueRefunds")).toBe(false);
    expect(hasFeaturePermission("OWNER", DEFAULT_MANAGER_PERMISSIONS, "canIssueRefunds")).toBe(true);

    const token = signSessionToken({
      userId: waiterUserId,
      homeTenantId: tenantAId,
      activeTenantId: tenantBId,
      role: "WAITER",
      name: "Waiter",
      email: "w@test.local",
    });
    expect(token.length).toBeGreaterThan(20);
    expect(
      resolveAuthorizedTenantId(
        {
          userId: waiterUserId,
          homeTenantId: tenantAId,
          activeTenantId: tenantBId,
          role: "WAITER",
          name: "W",
          email: "w@test.local",
          exp: Date.now() + 10000,
        },
        [tenantAId],
      ),
    ).toBe(tenantAId);
  });

  it("prevents duplicate offline Waiter orders via clientIdempotencyKey and routes items to multiple stations", async () => {
    const key = `idem-${Date.now()}`;
    const first = await ingestExternalOrder({
      tenantId: tenantAId,
      channel: "WAITER_POS",
      floorTableId: tableA1Id,
      waiterUserId,
      waiterName: "Waiter Alpha",
      customerName: "Table T1",
      customerPhone: "DINE_IN",
      fulfillmentType: "DINE_IN",
      clientIdempotencyKey: key,
      items: [
        { itemName: "Paneer Bowl", quantity: 2, unitPrice: 400 },
        { itemName: "Cold Coffee", quantity: 1, unitPrice: 180 },
      ],
    });
    const duplicateRetry = await ingestExternalOrder({
      tenantId: tenantAId,
      channel: "WAITER_POS",
      floorTableId: tableA1Id,
      customerName: "Table T1",
      customerPhone: "DINE_IN",
      fulfillmentType: "DINE_IN",
      clientIdempotencyKey: key,
      items: [
        { itemName: "Paneer Bowl", quantity: 2, unitPrice: 400 },
        { itemName: "Cold Coffee", quantity: 1, unitPrice: 180 },
      ],
    });

    expect(duplicateRetry.id).toBe(first.id);

    const tickets = await prisma.kitchenTicket.findMany({
      where: { orderId: first.id, tenantId: tenantAId },
      include: { kitchenStation: true, items: true },
    });
    expect(tickets.length).toBe(2); // Main Kitchen + Beverage

    // Only 1 station ready -> Order must remain PREPARING
    const bevTicket = tickets.find((t) => t.kitchenStation.code === "BEVERAGE")!;
    await updateKitchenTicketItemStatus({
      tenantId: tenantAId,
      ticketItemId: bevTicket.items[0]!.id,
      nextStatus: "READY",
      actorUserId: waiterUserId,
    });
    const midOrder = await prisma.order.findUniqueOrThrow({ where: { id: first.id } });
    expect(midOrder.status).toBe("PREPARING");

    // Second station bumped READY -> whole Order becomes READY & Table becomes FOOD_READY
    const mainTicket = tickets.find((t) => t.kitchenStation.code !== "BEVERAGE")!;
    await bumpOrReopenKitchenTicket({
      tenantId: tenantAId,
      kitchenTicketId: mainTicket.id,
      action: "BUMP",
      actorUserId: ownerUserId,
    });

    const [readyOrder, tableAfter] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: first.id } }),
      prisma.floorTable.findUniqueOrThrow({ where: { id: tableA1Id } }),
    ]);
    expect(readyOrder.status).toBe("READY");
    expect(tableAfter.status).toBe("FOOD_READY");
  });

  it("synchronizes Host walk-in seating, Waiter table transfer, GST billing settlement & inventory BOM deduction", async () => {
    const seated = await seatWalkInGuest({
      tenantId: tenantAId,
      guestName: "Walk-In Rahul",
      guestPhone: "+91 98000 11111",
      partySize: 4,
      floorTableId: tableA2Id,
      waiterUserId,
      actorUserId: ownerUserId,
    });
    expect(seated.seated).toBe(true);

    // Find open order from table T1 and transfer it or clean T2 first
    await markTableCleaned(tenantAId, tableA2Id);
    const transferRes = await transferTable({
      tenantId: tenantAId,
      fromTableId: tableA1Id,
      toTableId: tableA2Id,
      actorUserId: waiterUserId,
    });
    expect(transferRes.toCode).toBe("T2");

    const orderOnT2 = await prisma.order.findFirstOrThrow({
      where: { tenantId: tenantAId, floorTableId: tableA2Id },
    });

    // Generate GST invoice & settle split UPI + Cash payments
    const invoice = await generateInvoiceForOrder({
      tenantId: tenantAId,
      orderId: orderOnT2.id,
      issuedByUserId: ownerUserId,
    });
    expect(invoice.taxAmount).toBeGreaterThan(0); // 5% GST (2.5% CGST + 2.5% SGST)

    const half = Number((invoice.totalAmount / 2).toFixed(2));
    const rem = Number((invoice.totalAmount - half).toFixed(2));
    await settleInvoicePayment({
      tenantId: tenantAId,
      invoiceId: invoice.id,
      method: "CASH",
      amount: half,
      processedByUserId: ownerUserId,
    });
    const finalSettlement = await settleInvoicePayment({
      tenantId: tenantAId,
      invoiceId: invoice.id,
      method: "UPI",
      amount: rem,
      processedByUserId: ownerUserId,
    });

    expect(finalSettlement.invoice.status).toBe("PAID");
    const [paneerAfter, tableT2After] = await Promise.all([
      prisma.ingredient.findFirstOrThrow({ where: { tenantId: tenantAId, name: "Fresh Paneer" } }),
      prisma.floorTable.findUniqueOrThrow({ where: { id: tableA2Id } }),
    ]);
    expect(paneerAfter.currentStock).toBe(9); // 10 - (2 * 0.5)
    expect(tableT2After.status).toBe("CLEANING");

    // Verify refund deduction updates invoice cleanly
    const refund = await refundInvoicePayment({
      tenantId: tenantAId,
      paymentId: finalSettlement.payment.id,
      amount: 100,
      reason: "Goodwill adjustment",
      actorUserId: ownerUserId,
    });
    expect(refund.status).toBe("PARTIAL_REFUND");
  });

  it("verifies HMAC-signed Table QR tokens, blocks tampering, and enforces optional approval gate", async () => {
    const qrs = await ensureQrCodesForTenant(tenantAId);
    const t1Qr = qrs.find((q) => q.floorTableId === tableA1Id)!;
    const validSig = computeQrSignature(tenantASlug, "T1", t1Qr.signatureSecret);

    const okCheck = await verifyTableQrToken(tenantASlug, "T1", validSig, true);
    expect(okCheck.valid).toBe(true);

    // Tampered table code with T1's signature MUST fail
    const spoofed = await verifyTableQrToken(tenantASlug, "T2", validSig, false);
    expect(spoofed.valid).toBe(false);

    // Pending QR order requires approval before dispatching to KitchenTicket
    const pendingOrder = await ingestExternalOrder({
      tenantId: tenantAId,
      channel: "QR_DINE_IN",
      floorTableId: tableA1Id,
      requiresStaffApproval: true,
      customerName: "QR Guest",
      customerPhone: "+91 98111 22222",
      fulfillmentType: "DINE_IN",
      items: [{ itemName: "Paneer Bowl", quantity: 1, unitPrice: 400 }],
    });
    expect(pendingOrder.status).toBe("PENDING_APPROVAL");
    expect(
      await prisma.kitchenTicket.count({ where: { tenantId: tenantAId, orderId: pendingOrder.id } }),
    ).toBe(0);

    await approvePendingQrOrder(tenantAId, pendingOrder.id, ownerUserId);
    expect(
      await prisma.kitchenTicket.count({ where: { tenantId: tenantAId, orderId: pendingOrder.id } }),
    ).toBe(1);
  });

  it("filters sidebar navigation strictly per role and conditional manager permissions", () => {
    const labelsFor = (role: Parameters<typeof getNavigationForRole>[0], perms = DEFAULT_MANAGER_PERMISSIONS) =>
      getNavigationForRole(role, perms).flatMap((g) => g.items.map((i) => i.label));

    const sa = labelsFor("SUPER_ADMIN");
    expect(sa).toContain("SaaS Dashboard");
    expect(sa).toContain("Subscription Management");
    expect(sa).not.toContain("Stock & Suppliers");
    expect(canAccessBranchSwitcher("SUPER_ADMIN", 2)).toBe(true);

    const owner = labelsFor("OWNER");
    expect(owner).toContain("Morning Brief");
    expect(owner).toContain("AI & WhatsApp");
    expect(owner).not.toContain("SaaS Dashboard");

    const restrictedManager = labelsFor("MANAGER", {
      ...DEFAULT_MANAGER_PERMISSIONS,
      canManageStaff: false,
      canEditMenu: false,
      canManageSettings: false,
    });
    expect(restrictedManager).toContain("Manager Dashboard");
    expect(restrictedManager).toContain("POS Billing");
    expect(restrictedManager).not.toContain("Employees");
    expect(restrictedManager).not.toContain("Menu Management");
    expect(restrictedManager).not.toContain("Floor Plan");
    expect(restrictedManager).not.toContain("AI & WhatsApp");

    const waiter = labelsFor("WAITER");
    expect(waiter).toEqual([
      "My Tables",
      "Take Orders",
      "Active Orders",
      "Ready to Serve",
      "Bill Requests",
      "My Shift",
      "My Profile",
    ]);
    expect(canAccessBranchSwitcher("WAITER", 2)).toBe(false);

    const kitchen = labelsFor("KITCHEN_STAFF");
    expect(kitchen).toEqual([
      "Kitchen Display",
      "My Kitchen Station",
      "Active Tickets",
      "Completed Tickets",
      "My Shift",
      "My Profile",
    ]);
    expect(canAccessBranchSwitcher("KITCHEN_STAFF", 2)).toBe(false);

    const host = labelsFor("HOST");
    expect(host).toEqual([
      "Reception Dashboard",
      "Floor Plan",
      "Today's Reservations",
      "Walk-ins",
      "Waitlist",
      "Table Availability",
      "Guest Check-in",
      "My Shift",
      "My Profile",
    ]);
    expect(canAccessBranchSwitcher("HOST", 2)).toBe(false);
  });
});
