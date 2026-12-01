import { prisma } from "@/lib/db";
import { publishOutboxEvent } from "@/lib/services/events";
import { deductBomForOrder } from "@/lib/services/inventory";
import { createKitchenTicketsForOrderItems, ensureDefaultKitchenStations } from "@/lib/services/kds-routing";
import type { KitchenItemStatus } from "@prisma/client";

async function recomputeParentOrderAndTicketStatus(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  tenantId: string,
  kitchenTicketId: string,
  orderId: string,
  changedByUserId: string,
) {
  const [ticketItems, allOrderItems, order] = await Promise.all([
    tx.kitchenTicketItem.findMany({
      where: { tenantId, kitchenTicketId, status: { not: "CANCELLED" } },
    }),
    tx.kitchenTicketItem.findMany({
      where: { tenantId, kitchenTicket: { orderId }, status: { not: "CANCELLED" } },
    }),
    tx.order.findFirst({ where: { id: orderId, tenantId } }),
  ]);

  if (!order) return null;

  let nextTicketStatus: KitchenItemStatus = "PENDING";
  if (ticketItems.length > 0 && ticketItems.every((i) => i.status === "SERVED")) {
    nextTicketStatus = "SERVED";
  } else if (ticketItems.length > 0 && ticketItems.every((i) => i.status === "READY" || i.status === "SERVED")) {
    nextTicketStatus = "READY";
  } else if (ticketItems.some((i) => i.status === "PREPARING" || i.status === "READY" || i.status === "SERVED")) {
    nextTicketStatus = "PREPARING";
  }

  await tx.kitchenTicket.update({
    where: { id: kitchenTicketId },
    data: {
      status: nextTicketStatus,
      ...(nextTicketStatus === "PREPARING" ? { startedAt: new Date() } : {}),
      ...(nextTicketStatus === "READY" ? { readyAt: new Date() } : {}),
    },
  });

  // Order becomes READY only when EVERY non-cancelled item across ALL stations is READY/SERVED
  const allReadyOrServed =
    allOrderItems.length > 0 &&
    allOrderItems.every((i) => i.status === "READY" || i.status === "SERVED");
  const allServed = allOrderItems.length > 0 && allOrderItems.every((i) => i.status === "SERVED");
  const anyPreparingOrReady = allOrderItems.some(
    (i) => i.status === "PREPARING" || i.status === "READY" || i.status === "SERVED",
  );

  const nextOrderStatus = allServed
    ? "SERVED"
    : allReadyOrServed
      ? "READY"
      : anyPreparingOrReady
        ? "PREPARING"
        : "NEW";

  if (nextOrderStatus !== order.status) {
    await tx.order.update({
      where: { id: order.id },
      data: { status: nextOrderStatus },
    });
    await tx.orderStatusHistory.create({
      data: {
        tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: nextOrderStatus,
        changedByUserId,
        reason: "Updated from KDS station",
      },
    });
  }

  if (nextOrderStatus === "READY" && order.floorTableId) {
    await tx.floorTable.updateMany({
      where: { id: order.floorTableId, tenantId },
      data: { status: "FOOD_READY" },
    });
    await publishOutboxEvent(tx, {
      tenantId,
      topic: "waiter.alert",
      aggregateType: "Order",
      aggregateId: order.id,
      payload: {
        message: `All stations ready for ${order.orderNumber}${order.tableCodeSnapshot ? ` (Table ${order.tableCodeSnapshot})` : ""}`,
        orderId: order.id,
        floorTableId: order.floorTableId,
      },
    });
    await publishOutboxEvent(tx, {
      tenantId,
      topic: "kitchen.order.ready",
      aggregateType: "Order",
      aggregateId: order.id,
      payload: { orderId: order.id, orderNumber: order.orderNumber },
    });
  }

  await publishOutboxEvent(tx, {
    tenantId,
    topic: "kitchen.item.updated",
    aggregateType: "KitchenTicket",
    aggregateId: kitchenTicketId,
    payload: { orderId: order.id, ticketStatus: nextTicketStatus, orderStatus: nextOrderStatus },
  });

  return { order, nextOrderStatus };
}

export async function updateKitchenTicketItemStatus(input: {
  tenantId: string;
  ticketItemId: string;
  nextStatus: KitchenItemStatus;
  actorUserId: string;
}) {
  const ticketItem = await prisma.kitchenTicketItem.findFirst({
    where: { id: input.ticketItemId, tenantId: input.tenantId },
    include: { kitchenTicket: true },
  });
  if (!ticketItem) throw new Error("Kitchen ticket item not found.");

  const result = await prisma.$transaction(async (tx) => {
    await tx.kitchenTicketItem.update({
      where: { id: ticketItem.id },
      data: {
        status: input.nextStatus,
        ...(input.nextStatus === "PREPARING" && !ticketItem.startedAt ? { startedAt: new Date() } : {}),
        ...(input.nextStatus === "READY" ? { readyAt: new Date() } : {}),
        ...(input.nextStatus === "SERVED" ? { servedAt: new Date() } : {}),
      },
    });

    await tx.orderItem.updateMany({
      where: { id: ticketItem.orderItemId, tenantId: input.tenantId },
      data: { itemStatus: input.nextStatus },
    });

    await tx.orderItemStatusHistory.create({
      data: {
        tenantId: input.tenantId,
        orderItemId: ticketItem.orderItemId,
        kitchenTicketItemId: ticketItem.id,
        fromStatus: ticketItem.status,
        toStatus: input.nextStatus,
        changedByUserId: input.actorUserId,
      },
    });

    return recomputeParentOrderAndTicketStatus(
      tx,
      input.tenantId,
      ticketItem.kitchenTicketId,
      ticketItem.kitchenTicket.orderId,
      input.actorUserId,
    );
  });

  if (
    result?.order &&
    !result.order.bomDeducted &&
    (result.nextOrderStatus === "PREPARING" || result.nextOrderStatus === "READY")
  ) {
    await deductBomForOrder(input.tenantId, result.order.id);
  }

  return result;
}

export async function bumpOrReopenKitchenTicket(input: {
  tenantId: string;
  kitchenTicketId: string;
  action: "BUMP" | "START" | "REOPEN" | "FLAG_DELAY";
  actorUserId: string;
  reason?: string;
}) {
  const ticket = await prisma.kitchenTicket.findFirst({
    where: { id: input.kitchenTicketId, tenantId: input.tenantId },
    include: { items: true, order: true },
  });
  if (!ticket) throw new Error("Kitchen ticket not found.");

  if (input.action === "FLAG_DELAY") {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.kitchenTicket.update({
        where: { id: ticket.id },
        data: { isDelayed: true },
      });
      await publishOutboxEvent(tx, {
        tenantId: input.tenantId,
        topic: "waiter.alert",
        aggregateType: "KitchenTicket",
        aggregateId: ticket.id,
        payload: {
          message: `Kitchen delay flagged on ${ticket.ticketNumber} (${ticket.order.tableCodeSnapshot ?? ticket.order.orderNumber})${input.reason ? `: ${input.reason}` : ""}`,
        },
      });
      return updated;
    });
  }

  const targetStatus: KitchenItemStatus =
    input.action === "BUMP" ? "READY" : input.action === "START" ? "PREPARING" : "PREPARING";

  const res = await prisma.$transaction(async (tx) => {
    await tx.kitchenTicketItem.updateMany({
      where: {
        kitchenTicketId: ticket.id,
        tenantId: input.tenantId,
        status: { not: "CANCELLED" },
      },
      data: {
        status: targetStatus,
        ...(targetStatus === "READY" ? { readyAt: new Date() } : { startedAt: new Date(), readyAt: null }),
      },
    });

    await tx.orderItem.updateMany({
      where: {
        id: { in: ticket.items.filter((i) => i.status !== "CANCELLED").map((i) => i.orderItemId) },
        tenantId: input.tenantId,
      },
      data: { itemStatus: targetStatus },
    });

    await tx.kitchenTicket.update({
      where: { id: ticket.id },
      data: {
        status: targetStatus,
        ...(input.action === "BUMP" ? { bumpedAt: new Date(), readyAt: new Date() } : { bumpedAt: null }),
      },
    });

    return recomputeParentOrderAndTicketStatus(
      tx,
      input.tenantId,
      ticket.id,
      ticket.orderId,
      input.actorUserId,
    );
  });

  if (res?.order && !res.order.bomDeducted && (targetStatus === "PREPARING" || targetStatus === "READY")) {
    await deductBomForOrder(input.tenantId, res.order.id);
  }

  return res;
}

export async function getKdsWorkspaceData(tenantId: string) {
  await ensureDefaultKitchenStations(prisma, tenantId);

  // Backfill KitchenTickets once for any active legacy order missing tickets
  const unticketed = await prisma.order.findMany({
    where: {
      tenantId,
      status: { in: ["NEW", "PREPARING", "READY"] },
      kitchenTickets: { none: {} },
    },
    include: { items: true },
  });
  for (const ord of unticketed) {
    await prisma.$transaction(async (tx) => {
      await createKitchenTicketsForOrderItems(tx, {
        tenantId,
        orderId: ord.id,
        orderNumber: ord.orderNumber,
        priority: ord.priority,
        items: ord.items.map((i) => ({
          id: i.id,
          menuItemId: i.menuItemId,
          itemName: i.itemName,
          quantity: i.quantity,
          modifiers: i.modifiers,
          notes: i.notes,
        })),
      });
    });
  }

  const [tenant, settings, stations, tickets, menuItems] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { defaultPrinterType: true, escposBridgeUrl: true },
    }),
    prisma.kitchenStation.findMany({
      where: { tenantId, isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.kitchenTicket.findMany({
      where: { tenantId },
      include: {
        kitchenStation: true,
        items: true,
        order: {
          select: {
            id: true,
            orderNumber: true,
            channel: true,
            fulfillmentType: true,
            tableCodeSnapshot: true,
            guestCount: true,
            waiterName: true,
            status: true,
            priority: true,
            notes: true,
            createdAt: true,
          },
        },
      },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
    }),
    prisma.menuItem.findMany({
      where: { tenantId, isAvailable: true },
      include: { stationLinks: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
  ]);

  return { tenant, settings, stations, tickets, menuItems };
}
