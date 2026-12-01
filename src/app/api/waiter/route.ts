import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { FLOOR_SERVICE_ROLES } from "@/lib/rbac";
import { ingestExternalOrder } from "@/lib/services/orders";
import { publishOutboxEvent } from "@/lib/services/events";
import {
  addItemsToExistingOrder,
  assignWaiterToTable,
  cancelOrderItemWithAudit,
  markOrderServed,
  markTableCleaned,
  mergeTables,
  requestTableBill,
  splitOrderItemsToNewOrder,
  transferTable,
} from "@/lib/services/waiter";

const waiterPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("CLAIM_TABLE"),
    floorTableId: z.string(),
    guestCount: z.number().int().min(1).max(20).optional(),
  }),
  z.object({
    action: z.literal("SUBMIT_DINEIN_ORDER"),
    floorTableId: z.string(),
    guestCount: z.number().int().min(1).max(20).optional(),
    customerName: z.string().optional(),
    notes: z.string().optional(),
    discountPct: z.number().min(0).max(50).default(0),
    clientIdempotencyKey: z.string().min(6).optional(),
    items: z
      .array(
        z.object({
          menuItemId: z.string().optional(),
          itemName: z.string().min(1),
          quantity: z.number().int().min(1).max(50),
          unitPrice: z.number().min(0),
          modifiers: z.string().optional(),
          notes: z.string().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    action: z.literal("ADD_ITEMS"),
    orderId: z.string(),
    items: z
      .array(
        z.object({
          menuItemId: z.string().optional(),
          itemName: z.string().min(1),
          quantity: z.number().int().min(1).max(50),
          unitPrice: z.number().min(0),
          modifiers: z.string().optional(),
          notes: z.string().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    action: z.literal("CANCEL_ITEM"),
    orderId: z.string(),
    orderItemId: z.string(),
    reason: z.string().min(2),
  }),
  z.object({
    action: z.literal("SPLIT_ITEMS"),
    sourceOrderId: z.string(),
    itemIds: z.array(z.string()).min(1),
  }),
  z.object({
    action: z.literal("TRANSFER_TABLE"),
    fromTableId: z.string(),
    toTableId: z.string(),
  }),
  z.object({
    action: z.literal("MERGE_TABLES"),
    primaryTableId: z.string(),
    secondaryTableId: z.string(),
  }),
  z.object({
    action: z.literal("MARK_SERVED"),
    orderId: z.string(),
  }),
  z.object({
    action: z.literal("REQUEST_BILL"),
    floorTableId: z.string(),
  }),
  z.object({
    action: z.literal("MARK_CLEANED"),
    floorTableId: z.string(),
  }),
  z.object({
    action: z.literal("REQUEST_ASSISTANCE"),
    floorTableId: z.string(),
    message: z.string().min(2),
  }),
]);

export async function GET() {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId, userId, role, employeeProfile } = auth.ctx;

  const [tenant, tables, menuItems, activeOrders, users] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.floorTable.findMany({
      where: { tenantId, isActive: true },
      orderBy: [{ zone: "asc" }, { code: "asc" }],
    }),
    prisma.menuItem.findMany({
      where: { tenantId, isAvailable: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
    prisma.order.findMany({
      where: {
        tenantId,
        status: { notIn: ["COMPLETED", "CANCELLED"] },
        floorTableId: { not: null },
      },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.user.findMany({
      where: { tenantId, isActive: true },
      select: { id: true, name: true, employeeCode: true },
    }),
  ]);

  const userNameMap = new Map(users.map((u) => [u.id, u.name]));
  const maxDiscountPct =
    role === "OWNER" || role === "SUPER_ADMIN"
      ? 50
      : role === "MANAGER"
        ? Math.max(employeeProfile?.maxDiscountPct ?? 25, 25)
        : employeeProfile?.maxDiscountPct ?? 0;
  const canMergeTables =
    role === "OWNER" || role === "SUPER_ADMIN" || role === "MANAGER" || Boolean(employeeProfile?.canMergeTables);

  return NextResponse.json({
    ok: true,
    data: {
      tenant,
      waiter: {
        userId,
        name: auth.ctx.session.name,
        section: employeeProfile?.section ?? "ALL",
        maxDiscountPct,
        canMergeTables,
      },
      tables: tables.map((t) => ({
        ...t,
        assignedWaiterName: t.assignedWaiterId ? userNameMap.get(t.assignedWaiterId) ?? null : null,
      })),
      menuItems,
      activeOrders,
    },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(FLOOR_SERVICE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId, userId, role, employeeProfile } = auth.ctx;
  if (role === "HOST") {
    return NextResponse.json({ ok: false, error: "Hosts must use the Host Reception workspace" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = waiterPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid waiter POS request" }, { status: 400 });
  }

  const data = parsed.data;

  try {
    if (data.action === "CLAIM_TABLE") {
      const assignment = await assignWaiterToTable({
        tenantId,
        floorTableId: data.floorTableId,
        waiterUserId: userId,
        guestCount: data.guestCount,
      });
      return NextResponse.json({ ok: true, data: assignment });
    }

    if (data.action === "SUBMIT_DINEIN_ORDER") {
      const allowedDiscount =
        role === "OWNER" || role === "SUPER_ADMIN"
          ? 50
          : role === "MANAGER"
            ? Math.max(employeeProfile?.maxDiscountPct ?? 25, 25)
            : employeeProfile?.maxDiscountPct ?? 0;

      if (data.discountPct > allowedDiscount) {
        return NextResponse.json(
          {
            ok: false,
            error: `Discount ${data.discountPct}% exceeds your allowed maximum (${allowedDiscount}%)`,
          },
          { status: 403 },
        );
      }

      const subtotal = data.items.reduce((s, it) => s + it.unitPrice * it.quantity, 0);
      const discountAmount = Number(((subtotal * data.discountPct) / 100).toFixed(2));
      const table = await prisma.floorTable.findFirst({
        where: { id: data.floorTableId, tenantId },
        select: { code: true },
      });

      const order = await ingestExternalOrder({
        tenantId,
        channel: "WAITER_POS",
        floorTableId: data.floorTableId,
        waiterUserId: userId,
        waiterName: auth.ctx.session.name,
        guestCount: data.guestCount,
        discountAmount,
        clientIdempotencyKey: data.clientIdempotencyKey,
        customerName: data.customerName?.trim() || (table ? `Table ${table.code}` : "Dine-In Guest"),
        customerPhone: "DINE_IN",
        fulfillmentType: "DINE_IN",
        notes: data.notes,
        items: data.items,
      });
      return NextResponse.json({ ok: true, data: order }, { status: 201 });
    }

    if (data.action === "ADD_ITEMS") {
      const updated = await addItemsToExistingOrder({
        tenantId,
        orderId: data.orderId,
        actorUserId: userId,
        items: data.items,
      });
      return NextResponse.json({ ok: true, data: updated });
    }

    if (data.action === "CANCEL_ITEM") {
      const updated = await cancelOrderItemWithAudit({
        tenantId,
        orderId: data.orderId,
        orderItemId: data.orderItemId,
        actorUserId: userId,
        reason: data.reason,
      });
      return NextResponse.json({ ok: true, data: updated });
    }

    if (data.action === "SPLIT_ITEMS") {
      const split = await splitOrderItemsToNewOrder({
        tenantId,
        sourceOrderId: data.sourceOrderId,
        itemIds: data.itemIds,
        actorUserId: userId,
      });
      return NextResponse.json({ ok: true, data: split });
    }

    if (data.action === "TRANSFER_TABLE") {
      const res = await transferTable({
        tenantId,
        fromTableId: data.fromTableId,
        toTableId: data.toTableId,
        actorUserId: userId,
      });
      return NextResponse.json({ ok: true, data: res });
    }

    if (data.action === "MERGE_TABLES") {
      const allowed =
        role === "OWNER" || role === "SUPER_ADMIN" || role === "MANAGER" || Boolean(employeeProfile?.canMergeTables);
      if (!allowed) {
        return NextResponse.json(
          { ok: false, error: "You do not have table merge permission" },
          { status: 403 },
        );
      }
      const res = await mergeTables({
        tenantId,
        primaryTableId: data.primaryTableId,
        secondaryTableId: data.secondaryTableId,
        actorUserId: userId,
      });
      return NextResponse.json({ ok: true, data: res });
    }

    if (data.action === "MARK_SERVED") {
      await markOrderServed(tenantId, data.orderId, userId);
      return NextResponse.json({ ok: true });
    }

    if (data.action === "REQUEST_BILL") {
      await requestTableBill(tenantId, data.floorTableId);
      return NextResponse.json({ ok: true });
    }

    if (data.action === "MARK_CLEANED") {
      await markTableCleaned(tenantId, data.floorTableId);
      return NextResponse.json({ ok: true });
    }

    if (data.action === "REQUEST_ASSISTANCE") {
      await publishOutboxEvent(prisma, {
        tenantId,
        topic: "waiter.alert",
        aggregateType: "FloorTable",
        aggregateId: data.floorTableId,
        payload: {
          message: `Assistance requested by ${auth.ctx.session.name}: ${data.message}`,
          floorTableId: data.floorTableId,
        },
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "Unknown waiter action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Waiter operation failed" },
      { status: 400 },
    );
  }
}
