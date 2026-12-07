import { NextResponse } from "next/server";
import { z } from "zod";
import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { EXECUTIVE_ROLES, FLOOR_SERVICE_ROLES } from "@/lib/rbac";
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

async function verifyWaiterTableAccess(
  tenantId: string,
  floorTableId: string,
  userId: string,
  role: UserRole,
  options?: { allowClaimWhenAvailable?: boolean },
): Promise<{ ok: true; tableCode: string } | { ok: false; status: number; error: string }> {
  const table = await prisma.floorTable.findFirst({
    where: { id: floorTableId, tenantId, isActive: true },
    select: { id: true, code: true, status: true, assignedWaiterId: true },
  });
  if (!table) {
    return { ok: false, status: 404, error: "Floor table not found for this venue" };
  }
  if (EXECUTIVE_ROLES.includes(role)) {
    return { ok: true, tableCode: table.code };
  }
  const canTakeFreeTable =
    options?.allowClaimWhenAvailable && (table.status === "AVAILABLE" || table.status === "RELEASED");
  if (table.assignedWaiterId && table.assignedWaiterId !== userId && !canTakeFreeTable) {
    return {
      ok: false,
      status: 403,
      error: `Table ${table.code} is assigned to another waiter`,
    };
  }
  return { ok: true, tableCode: table.code };
}

async function verifyWaiterOrderAccess(
  tenantId: string,
  orderId: string,
  userId: string,
  role: UserRole,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, tenantId },
    include: { floorTable: { select: { assignedWaiterId: true, code: true } } },
  });
  if (!order) {
    return { ok: false, status: 404, error: "Order not found for this venue" };
  }
  if (EXECUTIVE_ROLES.includes(role)) {
    return { ok: true };
  }
  if (order.waiterUserId && order.waiterUserId !== userId) {
    return { ok: false, status: 403, error: "You cannot modify another waiter's order" };
  }
  if (order.floorTable?.assignedWaiterId && order.floorTable.assignedWaiterId !== userId) {
    return {
      ok: false,
      status: 403,
      error: `Table ${order.floorTable.code} order belongs to another waiter`,
    };
  }
  return { ok: true };
}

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
        ...(role === "WAITER"
          ? {
              OR: [
                { waiterUserId: userId },
                { floorTable: { assignedWaiterId: userId } },
                { floorTable: { assignedWaiterId: null } },
              ],
            }
          : {}),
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
      const check = await verifyWaiterTableAccess(tenantId, data.floorTableId, userId, role, {
        allowClaimWhenAvailable: true,
      });
      if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: check.status });

      const assignment = await assignWaiterToTable({
        tenantId,
        floorTableId: data.floorTableId,
        waiterUserId: userId,
        guestCount: data.guestCount,
      });
      return NextResponse.json({ ok: true, data: assignment });
    }

    if (data.action === "SUBMIT_DINEIN_ORDER") {
      const check = await verifyWaiterTableAccess(tenantId, data.floorTableId, userId, role, {
        allowClaimWhenAvailable: true,
      });
      if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: check.status });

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

      const menuItems = await prisma.menuItem.findMany({
        where: { tenantId, isAvailable: true },
      });
      const authoritativeItems = data.items.map((it) => {
        const matched = it.menuItemId
          ? menuItems.find((m) => m.id === it.menuItemId)
          : menuItems.find((m) => m.name.toLowerCase() === it.itemName.toLowerCase());
        if (it.menuItemId && !matched) {
          throw new Error("Selected menu item does not belong to this restaurant");
        }
        return {
          ...it,
          menuItemId: matched?.id,
          itemName: matched?.name ?? it.itemName,
          unitPrice: matched ? matched.price : it.unitPrice,
        };
      });

      const subtotal = authoritativeItems.reduce((s, it) => s + it.unitPrice * it.quantity, 0);
      const discountAmount = Number(((subtotal * data.discountPct) / 100).toFixed(2));

      const order = await ingestExternalOrder({
        tenantId,
        channel: "WAITER_POS",
        floorTableId: data.floorTableId,
        waiterUserId: userId,
        waiterName: auth.ctx.session.name,
        guestCount: data.guestCount,
        discountAmount,
        clientIdempotencyKey: data.clientIdempotencyKey,
        customerName: data.customerName?.trim() || `Table ${check.tableCode}`,
        customerPhone: "DINE_IN",
        fulfillmentType: "DINE_IN",
        notes: data.notes,
        items: authoritativeItems,
      });
      return NextResponse.json({ ok: true, data: order }, { status: 201 });
    }

    if (data.action === "ADD_ITEMS") {
      const orderAccess = await verifyWaiterOrderAccess(tenantId, data.orderId, userId, role);
      if (!orderAccess.ok) {
        return NextResponse.json({ ok: false, error: orderAccess.error }, { status: orderAccess.status });
      }
      const updated = await addItemsToExistingOrder({
        tenantId,
        orderId: data.orderId,
        actorUserId: userId,
        items: data.items,
      });
      return NextResponse.json({ ok: true, data: updated });
    }

    if (data.action === "CANCEL_ITEM") {
      const orderAccess = await verifyWaiterOrderAccess(tenantId, data.orderId, userId, role);
      if (!orderAccess.ok) {
        return NextResponse.json({ ok: false, error: orderAccess.error }, { status: orderAccess.status });
      }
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
      const orderAccess = await verifyWaiterOrderAccess(tenantId, data.sourceOrderId, userId, role);
      if (!orderAccess.ok) {
        return NextResponse.json({ ok: false, error: orderAccess.error }, { status: orderAccess.status });
      }
      const split = await splitOrderItemsToNewOrder({
        tenantId,
        sourceOrderId: data.sourceOrderId,
        itemIds: data.itemIds,
        actorUserId: userId,
      });
      return NextResponse.json({ ok: true, data: split });
    }

    if (data.action === "TRANSFER_TABLE") {
      const fromCheck = await verifyWaiterTableAccess(tenantId, data.fromTableId, userId, role);
      if (!fromCheck.ok) {
        return NextResponse.json({ ok: false, error: fromCheck.error }, { status: fromCheck.status });
      }
      const toCheck = await verifyWaiterTableAccess(tenantId, data.toTableId, userId, role, {
        allowClaimWhenAvailable: true,
      });
      if (!toCheck.ok) {
        return NextResponse.json({ ok: false, error: toCheck.error }, { status: toCheck.status });
      }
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
      const pCheck = await verifyWaiterTableAccess(tenantId, data.primaryTableId, userId, role);
      if (!pCheck.ok) return NextResponse.json({ ok: false, error: pCheck.error }, { status: pCheck.status });
      const sCheck = await verifyWaiterTableAccess(tenantId, data.secondaryTableId, userId, role);
      if (!sCheck.ok) return NextResponse.json({ ok: false, error: sCheck.error }, { status: sCheck.status });

      const res = await mergeTables({
        tenantId,
        primaryTableId: data.primaryTableId,
        secondaryTableId: data.secondaryTableId,
        actorUserId: userId,
      });
      return NextResponse.json({ ok: true, data: res });
    }

    if (data.action === "MARK_SERVED") {
      const orderAccess = await verifyWaiterOrderAccess(tenantId, data.orderId, userId, role);
      if (!orderAccess.ok) {
        return NextResponse.json({ ok: false, error: orderAccess.error }, { status: orderAccess.status });
      }
      await markOrderServed(tenantId, data.orderId, userId);
      return NextResponse.json({ ok: true });
    }

    if (data.action === "REQUEST_BILL") {
      const check = await verifyWaiterTableAccess(tenantId, data.floorTableId, userId, role);
      if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: check.status });
      await requestTableBill(tenantId, data.floorTableId);
      return NextResponse.json({ ok: true });
    }

    if (data.action === "MARK_CLEANED") {
      const check = await verifyWaiterTableAccess(tenantId, data.floorTableId, userId, role);
      if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: check.status });
      await markTableCleaned(tenantId, data.floorTableId);
      return NextResponse.json({ ok: true });
    }

    if (data.action === "REQUEST_ASSISTANCE") {
      const check = await verifyWaiterTableAccess(tenantId, data.floorTableId, userId, role);
      if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: check.status });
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
