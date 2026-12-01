import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { approveAndSendPurchaseOrder, syncLowStockPurchaseOrders } from "@/lib/services/inventory";

const inventorySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("APPROVE_PO"), purchaseOrderId: z.string() }),
  z.object({ action: z.literal("MARK_RECEIVED"), purchaseOrderId: z.string() }),
  z.object({ action: z.literal("SYNC_LOW_STOCK_POS") }),
  z.object({
    action: z.literal("ADJUST_STOCK"),
    ingredientId: z.string(),
    currentStock: z.number().min(0),
  }),
  z.object({
    action: z.literal("CREATE_MENU_ITEM"),
    name: z.string().min(1),
    category: z.string().min(1),
    price: z.number().positive(),
    description: z.string().optional(),
  }),
  z.object({
    action: z.literal("ADD_BOM_LINK"),
    menuItemId: z.string(),
    ingredientId: z.string(),
    quantityPerUnit: z.number().positive(),
  }),
]);

import { EXECUTIVE_ROLES, hasFeaturePermission } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [ingredients, suppliers, purchaseOrders, menuItems, todayOrdersCount, tenant] =
    await Promise.all([
      prisma.ingredient.findMany({
        where: { tenantId },
        include: { supplier: true },
        orderBy: { name: "asc" },
      }),
      prisma.supplier.findMany({ where: { tenantId }, orderBy: { name: "asc" } }),
      prisma.purchaseOrder.findMany({
        where: { tenantId },
        include: { supplier: true, items: { include: { ingredient: true } } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.menuItem.findMany({
        where: { tenantId },
        include: { recipeBomItems: { include: { ingredient: true } } },
        orderBy: [{ category: "asc" }, { name: "asc" }],
      }),
      prisma.order.count({ where: { tenantId } }),
      prisma.tenant.findUnique({ where: { id: tenantId } }),
    ]);

  return NextResponse.json({
    ok: true,
    data: { ingredients, suppliers, purchaseOrders, menuItems, todayOrdersCount, tenant },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = inventorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid inventory payload" }, { status: 400 });
  }

  const { tenantId, userId, role, managerPermissions } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "APPROVE_PO") {
      if (!hasFeaturePermission(role, managerPermissions, "canApprovePO")) {
        return NextResponse.json({ ok: false, error: "Purchase order approval permission required" }, { status: 403 });
      }
      const po = await approveAndSendPurchaseOrder(tenantId, data.purchaseOrderId, userId);
      return NextResponse.json({ ok: true, data: po });
    }
    if (data.action === "MARK_RECEIVED") {
      const po = await prisma.purchaseOrder.findFirst({
        where: { id: data.purchaseOrderId, tenantId },
        include: { items: true },
      });
      if (!po) return NextResponse.json({ ok: false, error: "PO not found" }, { status: 404 });

      await prisma.$transaction(async (tx) => {
        await tx.purchaseOrder.updateMany({
          where: { id: po.id, tenantId },
          data: { status: "RECEIVED" },
        });
        for (const item of po.items) {
          await tx.ingredient.updateMany({
            where: { id: item.ingredientId, tenantId },
            data: { currentStock: { increment: item.quantity } },
          });
        }
      });
      return NextResponse.json({ ok: true });
    }
    if (data.action === "SYNC_LOW_STOCK_POS") {
      const res = await syncLowStockPurchaseOrders(tenantId);
      return NextResponse.json({ ok: true, data: res });
    }
    if (data.action === "ADJUST_STOCK") {
      await prisma.ingredient.updateMany({
        where: { id: data.ingredientId, tenantId },
        data: { currentStock: data.currentStock },
      });
      const res = await syncLowStockPurchaseOrders(tenantId);
      return NextResponse.json({ ok: true, data: res });
    }
    if (data.action === "CREATE_MENU_ITEM") {
      if (!hasFeaturePermission(role, managerPermissions, "canEditMenu")) {
        return NextResponse.json({ ok: false, error: "Menu editing permission required" }, { status: 403 });
      }
      const created = await prisma.menuItem.create({
        data: {
          tenantId,
          name: data.name,
          category: data.category,
          price: data.price,
          description: data.description,
        },
      });
      return NextResponse.json({ ok: true, data: created });
    }
    if (data.action === "ADD_BOM_LINK") {
      if (!hasFeaturePermission(role, managerPermissions, "canEditMenu")) {
        return NextResponse.json({ ok: false, error: "Menu editing permission required" }, { status: 403 });
      }
      const [menuOwner, ingOwner] = await Promise.all([
        prisma.menuItem.findFirst({ where: { id: data.menuItemId, tenantId }, select: { id: true } }),
        prisma.ingredient.findFirst({ where: { id: data.ingredientId, tenantId }, select: { id: true } }),
      ]);
      if (!menuOwner || !ingOwner) {
        return NextResponse.json({ ok: false, error: "Menu item or ingredient not found for venue" }, { status: 404 });
      }
      const link = await prisma.recipeBomItem.upsert({
        where: {
          menuItemId_ingredientId: {
            menuItemId: data.menuItemId,
            ingredientId: data.ingredientId,
          },
        },
        update: { quantityPerUnit: data.quantityPerUnit },
        create: {
          tenantId,
          menuItemId: data.menuItemId,
          ingredientId: data.ingredientId,
          quantityPerUnit: data.quantityPerUnit,
        },
      });
      return NextResponse.json({ ok: true, data: link });
    }
    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Inventory action failed" },
      { status: 400 },
    );
  }
}
