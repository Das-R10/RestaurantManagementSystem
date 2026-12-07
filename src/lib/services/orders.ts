import { prisma } from "@/lib/db";
import { deductBomForOrder } from "@/lib/services/inventory";
import { dispatchWhatsAppMessage } from "@/lib/messaging/whatsapp";
import { publishOutboxEvent } from "@/lib/services/events";
import { createKitchenTicketsForOrderItems } from "@/lib/services/kds-routing";
import type {
  FulfillmentType,
  OrderChannel,
  OrderStatus,
  TicketPriority,
} from "@prisma/client";

export interface IngestOrderItemInput {
  menuItemId?: string;
  itemName: string;
  quantity: number;
  unitPrice: number;
  modifiers?: string;
  notes?: string;
}

export interface IngestOrderInput {
  tenantId: string;
  channel: OrderChannel;
  externalOrderId?: string;
  floorTableId?: string;
  waiterUserId?: string;
  waiterName?: string;
  guestCount?: number;
  priority?: TicketPriority;
  requiresStaffApproval?: boolean;
  clientIdempotencyKey?: string;
  discountAmount?: number;
  customerName: string;
  customerPhone: string;
  deliveryAddress?: string;
  fulfillmentType?: FulfillmentType;
  notes?: string;
  items: IngestOrderItemInput[];
}

export async function ingestExternalOrder(input: IngestOrderInput) {
  if (input.clientIdempotencyKey) {
    const existing = await prisma.order.findFirst({
      where: {
        tenantId: input.tenantId,
        clientIdempotencyKey: input.clientIdempotencyKey,
      },
      include: { items: true, kitchenTickets: true },
    });
    if (existing) {
      return existing;
    }
  }

  const [tenant, menuItems, table] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: input.tenantId } }),
    prisma.menuItem.findMany({ where: { tenantId: input.tenantId } }),
    input.floorTableId
      ? prisma.floorTable.findFirst({ where: { id: input.floorTableId, tenantId: input.tenantId } })
      : Promise.resolve(null),
  ]);

  if (!tenant) throw new Error("Tenant not found");
  if (input.floorTableId && !table) throw new Error("Selected floor table not found for venue");

  const resolvedItems = input.items.map((item) => {
    const matched =
      item.menuItemId
        ? menuItems.find((m) => m.id === item.menuItemId)
        : menuItems.find((m) => m.name.toLowerCase() === item.itemName.toLowerCase());
    if (item.menuItemId && !matched) {
      throw new Error("Selected menu item does not belong to this venue");
    }
    return {
      ...item,
      menuItemId: matched?.id ?? null,
      itemName: matched?.name ?? item.itemName,
      unitPrice: matched ? matched.price : item.unitPrice,
    };
  });

  const subtotal = Number(
    resolvedItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0).toFixed(2),
  );
  const discount = Math.min(subtotal, Math.max(0, Number(input.discountAmount ?? 0)));
  const total = Number(Math.max(0, subtotal - discount).toFixed(2));
  const initialStatus: OrderStatus = input.requiresStaffApproval ? "PENDING_APPROVAL" : "NEW";

  const createdOrder = await prisma.$transaction(async (tx) => {
    const existingOrders = await tx.order.findMany({
      where: { tenantId: input.tenantId },
      select: { orderNumber: true },
    });
    const maxNum = existingOrders.reduce((max, o) => {
      const num = Number.parseInt(o.orderNumber.replace(/[^0-9]/g, ""), 10);
      return Number.isFinite(num) && num > max ? num : max;
    }, 1040);
    const orderNumber = `#${maxNum + 1}`;

    const normalizedPhone = input.customerPhone.trim();
    let customerId: string | null = null;
    if (normalizedPhone && normalizedPhone !== "DINE_IN") {
      const customer = await tx.customer.upsert({
        where: {
          tenantId_phone: {
            tenantId: input.tenantId,
            phone: normalizedPhone,
          },
        },
        update: {
          name: input.customerName,
          orderCount: { increment: 1 },
          totalSpend: { increment: total },
          lastVisitAt: new Date(),
        },
        create: {
          tenantId: input.tenantId,
          name: input.customerName,
          phone: normalizedPhone,
          segment: "NEW",
          visitCount: 1,
          orderCount: 1,
          totalSpend: total,
          lastVisitAt: new Date(),
          favoriteItem: resolvedItems[0]?.itemName,
        },
      });
      customerId = customer.id;
    }

    const order = await tx.order.create({
      data: {
        tenantId: input.tenantId,
        orderNumber,
        channel: input.channel,
        externalOrderId: input.externalOrderId,
        floorTableId: table?.id ?? null,
        tableCodeSnapshot: table?.code ?? null,
        waiterUserId: input.waiterUserId ?? null,
        waiterName: input.waiterName ?? null,
        guestCount: input.guestCount ?? null,
        customerId,
        customerName: input.customerName,
        customerPhone: normalizedPhone,
        deliveryAddress: input.deliveryAddress,
        fulfillmentType: input.fulfillmentType ?? "DELIVERY",
        status: initialStatus,
        priority: input.priority ?? "NORMAL",
        subtotal,
        total,
        pickupEta: new Date(Date.now() + 20 * 60_000),
        requiresStaffApproval: Boolean(input.requiresStaffApproval),
        clientIdempotencyKey: input.clientIdempotencyKey ?? null,
        notes: input.notes,
        items: {
          create: resolvedItems.map((i) => ({
            tenantId: input.tenantId,
            menuItemId: i.menuItemId,
            itemName: i.itemName,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            modifiers: i.modifiers,
            notes: i.notes,
            itemStatus: "PENDING",
          })),
        },
      },
      include: { items: true },
    });

    await tx.orderStatusHistory.create({
      data: {
        tenantId: input.tenantId,
        orderId: order.id,
        fromStatus: null,
        toStatus: initialStatus,
        changedByUserId: input.waiterUserId ?? null,
        reason: `Ingested via ${input.channel}`,
      },
    });

    if (table) {
      await tx.floorTable.updateMany({
        where: { id: table.id, tenantId: input.tenantId },
        data: {
          status: input.requiresStaffApproval ? "OCCUPIED" : "ORDER_PENDING",
          occupiedSince: table.occupiedSince ?? new Date(),
          activeGuestCount: input.guestCount ?? table.activeGuestCount ?? table.capacity,
          ...(input.waiterUserId ? { assignedWaiterId: input.waiterUserId } : {}),
        },
      });
    }

    if (input.requiresStaffApproval) {
      await tx.actionItem.create({
        data: {
          tenantId: input.tenantId,
          category: "QR_ORDER_APPROVAL",
          title: `Approve QR Order ${orderNumber}${table ? ` · Table ${table.code}` : ""}`,
          subtitle: `${resolvedItems.map((i) => `${i.quantity}× ${i.itemName}`).join(", ")}`,
          urgency: "HIGH",
          status: "PENDING",
          targetEntityType: "Order",
          targetEntityId: order.id,
          payloadJson: { orderNumber, tableCode: table?.code ?? null },
        },
      });

      await publishOutboxEvent(tx, {
        tenantId: input.tenantId,
        topic: "qr.order.pending",
        aggregateType: "Order",
        aggregateId: order.id,
        payload: { orderId: order.id, orderNumber, tableCode: table?.code ?? null },
      });
    } else {
      await createKitchenTicketsForOrderItems(tx, {
        tenantId: input.tenantId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        priority: input.priority ?? "NORMAL",
        items: order.items.map((it) => ({
          id: it.id,
          menuItemId: it.menuItemId,
          itemName: it.itemName,
          quantity: it.quantity,
          modifiers: it.modifiers,
          notes: it.notes,
        })),
      });
    }

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "order.created",
      aggregateType: "Order",
      aggregateId: order.id,
      payload: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        channel: order.channel,
        floorTableId: order.floorTableId,
        tableCode: order.tableCodeSnapshot,
        status: order.status,
      },
    });

    if (table) {
      await publishOutboxEvent(tx, {
        tenantId: input.tenantId,
        topic: "table.updated",
        aggregateType: "FloorTable",
        aggregateId: table.id,
        payload: { tableId: table.id, code: table.code },
      });
    }

    return order;
  });

  return prisma.order.findFirstOrThrow({
    where: { id: createdOrder.id, tenantId: input.tenantId },
    include: { items: true, kitchenTickets: true },
  });
}

export async function advanceOrderStatus(
  tenantId: string,
  orderId: string,
  nextStatus: OrderStatus,
  changedByUserId?: string,
) {
  const [tenant, order] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.order.findFirst({ where: { id: orderId, tenantId } }),
  ]);

  if (!tenant || !order) throw new Error("Order not found for tenant.");

  await prisma.$transaction(async (tx) => {
    await tx.order.updateMany({
      where: { id: order.id, tenantId },
      data: { status: nextStatus },
    });

    await tx.orderStatusHistory.create({
      data: {
        tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus: nextStatus,
        changedByUserId: changedByUserId ?? null,
      },
    });

    if (order.floorTableId) {
      if (nextStatus === "READY") {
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
            message: `Order ${order.orderNumber} (${order.tableCodeSnapshot ?? "Table"}) is READY to serve`,
            orderId: order.id,
            floorTableId: order.floorTableId,
          },
        });
      } else if (nextStatus === "SERVED") {
        await tx.floorTable.updateMany({
          where: { id: order.floorTableId, tenantId },
          data: { status: "OCCUPIED" },
        });
      }
      await publishOutboxEvent(tx, {
        tenantId,
        topic: "table.updated",
        aggregateType: "FloorTable",
        aggregateId: order.floorTableId,
        payload: { tableId: order.floorTableId },
      });
    }

    await publishOutboxEvent(tx, {
      tenantId,
      topic: nextStatus === "READY" ? "kitchen.order.ready" : "order.updated",
      aggregateType: "Order",
      aggregateId: order.id,
      payload: { orderId: order.id, orderNumber: order.orderNumber, status: nextStatus },
    });
  });

  if (
    !order.bomDeducted &&
    (nextStatus === "PREPARING" || nextStatus === "READY" || nextStatus === "SERVED" || nextStatus === "COMPLETED")
  ) {
    await deductBomForOrder(tenantId, order.id);
  }

  if (
    (nextStatus === "READY" || nextStatus === "OUT_FOR_DELIVERY") &&
    order.fulfillmentType !== "DINE_IN" &&
    order.customerPhone !== "DINE_IN"
  ) {
    const messageBody =
      nextStatus === "OUT_FOR_DELIVERY"
        ? `Your rider is on the way for Order ${order.orderNumber} from ${tenant.name}!`
        : order.fulfillmentType === "PICKUP"
          ? `Order ${order.orderNumber} is ready for pickup at ${tenant.name}!`
          : `Order ${order.orderNumber} is packed and ready for rider handoff at ${tenant.name}.`;

    await dispatchWhatsAppMessage({
      tenantId,
      customerPhone: order.customerPhone,
      customerName: order.customerName,
      senderType: "SYSTEM",
      toolUsed: "order_status_notification",
      body: messageBody,
    });
  }

  return prisma.order.findFirst({
    where: { id: order.id, tenantId },
    include: { items: true, kitchenTickets: true },
  });
}
