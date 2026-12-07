import { prisma } from "@/lib/db";
import { publishOutboxEvent } from "@/lib/services/events";
import { createKitchenTicketsForOrderItems } from "@/lib/services/kds-routing";
import { deductBomForOrder } from "@/lib/services/inventory";
import type { IngestOrderItemInput } from "@/lib/services/orders";

export async function assignWaiterToTable(input: {
  tenantId: string;
  floorTableId: string;
  waiterUserId: string;
  guestCount?: number;
}) {
  const table = await prisma.floorTable.findFirst({
    where: { id: input.floorTableId, tenantId: input.tenantId, isActive: true },
  });
  if (!table) throw new Error("Floor table not found for venue.");

  return prisma.$transaction(async (tx) => {
    await tx.tableAssignment.updateMany({
      where: { tenantId: input.tenantId, floorTableId: table.id, isActive: true },
      data: { isActive: false, releasedAt: new Date() },
    });

    const assignment = await tx.tableAssignment.create({
      data: {
        tenantId: input.tenantId,
        floorTableId: table.id,
        waiterUserId: input.waiterUserId,
        isActive: true,
      },
    });

    const nextStatus = table.status === "AVAILABLE" || table.status === "RELEASED" ? "OCCUPIED" : table.status;
    await tx.floorTable.updateMany({
      where: { id: table.id, tenantId: input.tenantId },
      data: {
        assignedWaiterId: input.waiterUserId,
        status: nextStatus,
        occupiedSince: table.occupiedSince ?? new Date(),
        activeGuestCount: input.guestCount ?? table.activeGuestCount ?? table.capacity,
      },
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "table.assigned",
      aggregateType: "FloorTable",
      aggregateId: table.id,
      payload: { floorTableId: table.id, waiterUserId: input.waiterUserId, code: table.code },
    });

    return assignment;
  });
}

export async function addItemsToExistingOrder(input: {
  tenantId: string;
  orderId: string;
  actorUserId: string;
  items: IngestOrderItemInput[];
}) {
  const [order, menuItems] = await Promise.all([
    prisma.order.findFirst({
      where: { id: input.orderId, tenantId: input.tenantId },
      include: { items: true },
    }),
    prisma.menuItem.findMany({ where: { tenantId: input.tenantId } }),
  ]);

  if (!order) throw new Error("Order not found for venue.");
  if (order.status === "CANCELLED" || order.status === "COMPLETED") {
    throw new Error("Cannot append items to a closed order.");
  }

  const resolved = input.items.map((item) => {
    const matched = item.menuItemId
      ? menuItems.find((m) => m.id === item.menuItemId)
      : menuItems.find((m) => m.name.toLowerCase() === item.itemName.toLowerCase());
    if (item.menuItemId && !matched) {
      throw new Error("Selected menu item does not belong to this venue.");
    }
    return {
      menuItemId: matched?.id ?? null,
      itemName: matched?.name ?? item.itemName,
      quantity: item.quantity,
      unitPrice: matched ? matched.price : item.unitPrice,
      modifiers: item.modifiers ?? null,
      notes: item.notes ?? null,
    };
  });

  const deltaAmount = resolved.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);

  return prisma.$transaction(async (tx) => {
    const newItems = [];
    for (const r of resolved) {
      const created = await tx.orderItem.create({
        data: {
          tenantId: input.tenantId,
          orderId: order.id,
          menuItemId: r.menuItemId,
          itemName: r.itemName,
          quantity: r.quantity,
          unitPrice: r.unitPrice,
          modifiers: r.modifiers,
          notes: r.notes,
          itemStatus: "PENDING",
        },
      });
      newItems.push(created);
    }

    const updatedOrder = await tx.order.update({
      where: { id: order.id },
      data: {
        subtotal: Number((order.subtotal + deltaAmount).toFixed(2)),
        total: Number((order.total + deltaAmount).toFixed(2)),
        status: order.status === "READY" || order.status === "SERVED" ? "PREPARING" : order.status,
      },
      include: { items: true },
    });

    if (order.floorTableId) {
      await tx.floorTable.updateMany({
        where: { id: order.floorTableId, tenantId: input.tenantId },
        data: { status: "ORDER_PENDING" },
      });
    }

    await createKitchenTicketsForOrderItems(tx, {
      tenantId: input.tenantId,
      orderId: order.id,
      orderNumber: `${order.orderNumber}+`,
      priority: order.priority,
      items: newItems.map((ni) => ({
        id: ni.id,
        menuItemId: ni.menuItemId,
        itemName: ni.itemName,
        quantity: ni.quantity,
        modifiers: ni.modifiers,
        notes: ni.notes,
      })),
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "order.updated",
      aggregateType: "Order",
      aggregateId: order.id,
      payload: { orderId: order.id, orderNumber: order.orderNumber, addedCount: newItems.length },
    });

    return updatedOrder;
  });
}

export async function cancelOrderItemWithAudit(input: {
  tenantId: string;
  orderId: string;
  orderItemId: string;
  actorUserId: string;
  reason: string;
}) {
  const item = await prisma.orderItem.findFirst({
    where: { id: input.orderItemId, orderId: input.orderId, tenantId: input.tenantId },
    include: { order: true },
  });
  if (!item) throw new Error("Order item not found.");
  if (item.itemStatus === "CANCELLED") return item.order;

  return prisma.$transaction(async (tx) => {
    await tx.orderItem.update({
      where: { id: item.id },
      data: {
        itemStatus: "CANCELLED",
        cancelledAt: new Date(),
        cancelReason: input.reason,
        cancelledByUserId: input.actorUserId,
      },
    });

    await tx.orderItemStatusHistory.create({
      data: {
        tenantId: input.tenantId,
        orderItemId: item.id,
        fromStatus: item.itemStatus,
        toStatus: "CANCELLED",
        changedByUserId: input.actorUserId,
        reason: input.reason,
      },
    });

    await tx.kitchenTicketItem.updateMany({
      where: { orderItemId: item.id, tenantId: input.tenantId },
      data: { status: "CANCELLED" },
    });

    const remainingItems = await tx.orderItem.findMany({
      where: { orderId: item.orderId, tenantId: input.tenantId, itemStatus: { not: "CANCELLED" } },
    });
    const newSubtotal = Number(
      remainingItems.reduce((s, it) => s + it.unitPrice * it.quantity, 0).toFixed(2),
    );
    const updatedOrder = await tx.order.update({
      where: { id: item.orderId },
      data: {
        subtotal: newSubtotal,
        total: newSubtotal,
        ...(remainingItems.length === 0 ? { status: "CANCELLED" } : {}),
      },
      include: { items: true },
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "order.updated",
      aggregateType: "Order",
      aggregateId: item.orderId,
      payload: { orderId: item.orderId, cancelledItemId: item.id, reason: input.reason },
    });

    return updatedOrder;
  });
}

export async function transferTable(input: {
  tenantId: string;
  fromTableId: string;
  toTableId: string;
  actorUserId: string;
}) {
  if (input.fromTableId === input.toTableId) throw new Error("Source and destination tables match.");

  const [fromTable, toTable] = await Promise.all([
    prisma.floorTable.findFirst({ where: { id: input.fromTableId, tenantId: input.tenantId, isActive: true } }),
    prisma.floorTable.findFirst({ where: { id: input.toTableId, tenantId: input.tenantId, isActive: true } }),
  ]);

  if (!fromTable || !toTable) throw new Error("Table not found for venue.");
  if (toTable.status !== "AVAILABLE" && toTable.status !== "RELEASED") {
    throw new Error(`Destination table ${toTable.code} is not available.`);
  }

  return prisma.$transaction(async (tx) => {
    await tx.order.updateMany({
      where: {
        tenantId: input.tenantId,
        floorTableId: fromTable.id,
        status: { notIn: ["COMPLETED", "CANCELLED"] },
      },
      data: {
        floorTableId: toTable.id,
        tableCodeSnapshot: toTable.code,
      },
    });

    await tx.tableAssignment.updateMany({
      where: { tenantId: input.tenantId, floorTableId: fromTable.id, isActive: true },
      data: { floorTableId: toTable.id },
    });

    await tx.floorTable.update({
      where: { id: toTable.id },
      data: {
        status: fromTable.status === "AVAILABLE" ? "OCCUPIED" : fromTable.status,
        activeGuestCount: fromTable.activeGuestCount,
        occupiedSince: fromTable.occupiedSince ?? new Date(),
        assignedWaiterId: fromTable.assignedWaiterId ?? input.actorUserId,
      },
    });

    await tx.floorTable.update({
      where: { id: fromTable.id },
      data: {
        status: "AVAILABLE",
        activeGuestCount: null,
        occupiedSince: null,
        assignedWaiterId: null,
      },
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "table.updated",
      aggregateType: "FloorTable",
      aggregateId: toTable.id,
      payload: { fromTableId: fromTable.id, toTableId: toTable.id, code: toTable.code },
    });

    return { fromCode: fromTable.code, toCode: toTable.code };
  });
}

export async function mergeTables(input: {
  tenantId: string;
  primaryTableId: string;
  secondaryTableId: string;
  actorUserId: string;
}) {
  if (input.primaryTableId === input.secondaryTableId) throw new Error("Select two distinct tables.");

  const [primary, secondary] = await Promise.all([
    prisma.floorTable.findFirst({ where: { id: input.primaryTableId, tenantId: input.tenantId } }),
    prisma.floorTable.findFirst({ where: { id: input.secondaryTableId, tenantId: input.tenantId } }),
  ]);

  if (!primary || !secondary) throw new Error("Table not found.");

  return prisma.$transaction(async (tx) => {
    await tx.order.updateMany({
      where: {
        tenantId: input.tenantId,
        floorTableId: secondary.id,
        status: { notIn: ["COMPLETED", "CANCELLED"] },
      },
      data: {
        floorTableId: primary.id,
        tableCodeSnapshot: primary.code,
      },
    });

    await tx.tableAssignment.updateMany({
      where: { tenantId: input.tenantId, floorTableId: secondary.id, isActive: true },
      data: { isActive: false, releasedAt: new Date() },
    });

    await tx.floorTable.update({
      where: { id: primary.id },
      data: {
        status: primary.status === "AVAILABLE" ? "OCCUPIED" : primary.status,
        activeGuestCount: (primary.activeGuestCount ?? 0) + (secondary.activeGuestCount ?? 0),
        occupiedSince: primary.occupiedSince ?? secondary.occupiedSince ?? new Date(),
        assignedWaiterId: primary.assignedWaiterId ?? input.actorUserId,
      },
    });

    await tx.floorTable.update({
      where: { id: secondary.id },
      data: {
        status: "AVAILABLE",
        activeGuestCount: null,
        occupiedSince: null,
        assignedWaiterId: null,
      },
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "table.updated",
      aggregateType: "FloorTable",
      aggregateId: primary.id,
      payload: { mergedFrom: secondary.code, into: primary.code },
    });

    return { primaryCode: primary.code, mergedCode: secondary.code };
  });
}

export async function splitOrderItemsToNewOrder(input: {
  tenantId: string;
  sourceOrderId: string;
  itemIds: string[];
  actorUserId: string;
}) {
  if (input.itemIds.length === 0) throw new Error("Select at least one item to split.");

  const source = await prisma.order.findFirst({
    where: { id: input.sourceOrderId, tenantId: input.tenantId },
    include: { items: true },
  });
  if (!source) throw new Error("Source order not found.");

  const moveItems = source.items.filter((i) => input.itemIds.includes(i.id) && i.itemStatus !== "CANCELLED");
  const stayItems = source.items.filter((i) => !input.itemIds.includes(i.id) && i.itemStatus !== "CANCELLED");

  if (moveItems.length === 0 || stayItems.length === 0) {
    throw new Error("Order must retain at least one item on each split check.");
  }

  return prisma.$transaction(async (tx) => {
    const existingOrders = await tx.order.findMany({
      where: { tenantId: input.tenantId },
      select: { orderNumber: true },
    });
    const maxNum = existingOrders.reduce((max, o) => {
      const num = Number.parseInt(o.orderNumber.replace(/[^0-9]/g, ""), 10);
      return Number.isFinite(num) && num > max ? num : max;
    }, 1040);

    const splitTotal = Number(
      moveItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0).toFixed(2),
    );
    const remainTotal = Number(
      stayItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0).toFixed(2),
    );

    const newOrder = await tx.order.create({
      data: {
        tenantId: input.tenantId,
        orderNumber: `#${maxNum + 1}`,
        channel: source.channel,
        floorTableId: source.floorTableId,
        tableCodeSnapshot: source.tableCodeSnapshot,
        waiterUserId: input.actorUserId,
        waiterName: source.waiterName,
        customerName: `${source.customerName} (Split)`,
        customerPhone: source.customerPhone,
        fulfillmentType: source.fulfillmentType,
        status: source.status,
        subtotal: splitTotal,
        total: splitTotal,
        bomDeducted: source.bomDeducted,
        notes: `Split from ${source.orderNumber}`,
      },
    });

    await tx.orderItem.updateMany({
      where: { id: { in: moveItems.map((m) => m.id) }, tenantId: input.tenantId },
      data: { orderId: newOrder.id },
    });

    await tx.order.update({
      where: { id: source.id },
      data: { subtotal: remainTotal, total: remainTotal },
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "order.updated",
      aggregateType: "Order",
      aggregateId: source.id,
      payload: { sourceOrderId: source.id, splitOrderId: newOrder.id },
    });

    return newOrder;
  });
}

export async function markOrderServed(tenantId: string, orderId: string, actorUserId: string) {
  const order = await prisma.order.findFirst({ where: { id: orderId, tenantId } });
  if (!order) throw new Error("Order not found.");

  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: order.id },
      data: { status: "SERVED" },
    });
    await tx.orderStatusHistory.create({
      data: {
        tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: "SERVED",
        changedByUserId: actorUserId,
      },
    });
    await tx.kitchenTicketItem.updateMany({
      where: { tenantId, kitchenTicket: { orderId: order.id }, status: { not: "CANCELLED" } },
      data: { status: "SERVED", servedAt: new Date() },
    });
    if (order.floorTableId) {
      await tx.floorTable.updateMany({
        where: { id: order.floorTableId, tenantId },
        data: { status: "OCCUPIED" },
      });
    }
    await publishOutboxEvent(tx, {
      tenantId,
      topic: "order.updated",
      aggregateType: "Order",
      aggregateId: order.id,
      payload: { orderId: order.id, status: "SERVED" },
    });
  });

  if (!order.bomDeducted) {
    await deductBomForOrder(tenantId, order.id);
  }
}

export async function requestTableBill(tenantId: string, floorTableId: string) {
  const table = await prisma.floorTable.findFirst({ where: { id: floorTableId, tenantId } });
  if (!table) throw new Error("Table not found.");

  await prisma.$transaction(async (tx) => {
    await tx.floorTable.update({
      where: { id: table.id },
      data: { status: "BILL_REQUESTED" },
    });
    await publishOutboxEvent(tx, {
      tenantId,
      topic: "table.updated",
      aggregateType: "FloorTable",
      aggregateId: table.id,
      payload: { tableId: table.id, code: table.code, status: "BILL_REQUESTED" },
    });
    await publishOutboxEvent(tx, {
      tenantId,
      topic: "waiter.alert",
      aggregateType: "FloorTable",
      aggregateId: table.id,
      payload: { message: `Table ${table.code} requested the bill.` },
    });
  });
}

export async function markTableCleaned(tenantId: string, floorTableId: string) {
  const table = await prisma.floorTable.findFirst({ where: { id: floorTableId, tenantId } });
  if (!table) throw new Error("Table not found.");

  await prisma.$transaction(async (tx) => {
    await tx.tableAssignment.updateMany({
      where: { tenantId, floorTableId: table.id, isActive: true },
      data: { isActive: false, releasedAt: new Date() },
    });
    await tx.floorTable.update({
      where: { id: table.id },
      data: {
        status: "AVAILABLE",
        activeGuestCount: null,
        occupiedSince: null,
        assignedWaiterId: null,
      },
    });
    await publishOutboxEvent(tx, {
      tenantId,
      topic: "table.cleaned",
      aggregateType: "FloorTable",
      aggregateId: table.id,
      payload: { tableId: table.id, code: table.code, status: "AVAILABLE" },
    });
  });
}
