import crypto from "node:crypto";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { publishOutboxEvent } from "@/lib/services/events";
import { createKitchenTicketsForOrderItems } from "@/lib/services/kds-routing";

export function computeQrSignature(tenantSlug: string, tableCode: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${tenantSlug}:${tableCode}`)
    .digest("hex")
    .slice(0, 16);
}

export async function ensureQrCodesForTenant(tenantId: string) {
  const [tenant, tables, existing] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.floorTable.findMany({ where: { tenantId, isActive: true }, orderBy: { code: "asc" } }),
    prisma.customerQRCode.findMany({ where: { tenantId } }),
  ]);
  if (!tenant) throw new Error("Tenant not found");

  const existingByTable = new Map(existing.map((q) => [q.floorTableId, q]));
  for (const table of tables) {
    if (!existingByTable.has(table.id)) {
      await prisma.customerQRCode.create({
        data: {
          tenantId,
          floorTableId: table.id,
          qrSlug: `${tenant.slug}-${table.code.toLowerCase()}`,
          signatureSecret: crypto.randomBytes(16).toString("hex"),
          isActive: true,
        },
      });
    }
  }

  return prisma.customerQRCode.findMany({
    where: { tenantId },
    include: { floorTable: true },
    orderBy: { floorTable: { code: "asc" } },
  });
}

export async function verifyTableQrToken(
  tenantSlug: string,
  tableCode: string | undefined,
  sig: string | undefined,
  recordScan = false,
) {
  if (!tableCode || !sig) {
    return { valid: false as const, reason: "Missing table QR token" };
  }

  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    include: { settings: true },
  });
  if (!tenant || !tenant.isActive) {
    return { valid: false as const, reason: "Restaurant not found" };
  }

  const table = await prisma.floorTable.findFirst({
    where: {
      tenantId: tenant.id,
      code: tableCode.toUpperCase(),
      isActive: true,
    },
  });
  if (!table) {
    return { valid: false as const, reason: "Table does not belong to this restaurant" };
  }

  await ensureQrCodesForTenant(tenant.id);
  const qr = await prisma.customerQRCode.findUnique({
    where: {
      tenantId_floorTableId: {
        tenantId: tenant.id,
        floorTableId: table.id,
      },
    },
  });

  if (!qr || !qr.isActive) {
    return { valid: false as const, reason: "Table QR code is inactive" };
  }

  const expectedSig = computeQrSignature(tenant.slug, table.code, qr.signatureSecret);
  const providedBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);

  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false as const, reason: "Invalid or tampered QR signature" };
  }

  if (recordScan) {
    await prisma.customerQRCode.update({
      where: { id: qr.id },
      data: { scanCount: { increment: 1 }, lastScannedAt: new Date() },
    });
  }

  return {
    valid: true as const,
    tenant,
    table,
    qr,
  };
}

export async function renderQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: "svg",
    margin: 1,
    width: 150,
    color: { dark: "#1C1917", light: "#FFFFFF" },
  });
}

export async function approvePendingQrOrder(tenantId: string, orderId: string, actorUserId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, tenantId },
    include: { items: true },
  });
  if (!order) throw new Error("Order not found.");
  if (order.status !== "PENDING_APPROVAL") {
    return order;
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id: order.id },
      data: {
        status: "NEW",
        requiresStaffApproval: false,
        approvedByUserId: actorUserId,
      },
      include: { items: true },
    });

    await tx.orderStatusHistory.create({
      data: {
        tenantId,
        orderId: order.id,
        fromStatus: "PENDING_APPROVAL",
        toStatus: "NEW",
        changedByUserId: actorUserId,
        reason: "QR order approved for kitchen",
      },
    });

    if (order.floorTableId) {
      await tx.floorTable.updateMany({
        where: { id: order.floorTableId, tenantId },
        data: { status: "ORDER_PENDING" },
      });
    }

    await tx.actionItem.updateMany({
      where: {
        tenantId,
        targetEntityType: "Order",
        targetEntityId: order.id,
        status: "PENDING",
      },
      data: {
        status: "RESOLVED",
        resolvedAt: new Date(),
        resolvedByUserId: actorUserId,
      },
    });

    await createKitchenTicketsForOrderItems(tx, {
      tenantId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      priority: order.priority,
      items: order.items.map((i) => ({
        id: i.id,
        menuItemId: i.menuItemId,
        itemName: i.itemName,
        quantity: i.quantity,
        modifiers: i.modifiers,
        notes: i.notes,
      })),
    });

    await publishOutboxEvent(tx, {
      tenantId,
      topic: "order.updated",
      aggregateType: "Order",
      aggregateId: order.id,
      payload: { orderId: order.id, status: "NEW", approved: true },
    });

    return updated;
  });
}
