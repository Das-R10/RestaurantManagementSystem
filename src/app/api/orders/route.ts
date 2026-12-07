import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { advanceOrderStatus, ingestExternalOrder } from "@/lib/services/orders";

const orderPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ADVANCE_STATUS"),
    orderId: z.string(),
    status: z.enum(["NEW", "PREPARING", "READY", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"]),
  }),
  z.object({
    action: z.literal("MARK_KOT_PRINTED"),
    orderId: z.string(),
  }),
  z.object({
    action: z.literal("CREATE_ORDER"),
    channel: z.enum(["ZOMATO", "SWIGGY", "GRABFOOD", "FOODPANDA", "UBEREATS", "DIRECT_WEB"]),
    customerName: z.string().min(1),
    customerPhone: z.string().min(4),
    deliveryAddress: z.string().optional(),
    fulfillmentType: z.enum(["DELIVERY", "PICKUP", "DINE_IN"]).default("DELIVERY"),
    items: z
      .array(
        z.object({
          menuItemId: z.string().optional(),
          itemName: z.string().min(1),
          quantity: z.number().int().min(1),
          unitPrice: z.number().min(0),
          modifiers: z.string().optional(),
        }),
      )
      .min(1),
  }),
]);

import { EXECUTIVE_ROLES } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [orders, menuItems, tenant] = await Promise.all([
    prisma.order.findMany({
      where: { tenantId },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.menuItem.findMany({ where: { tenantId, isAvailable: true } }),
    prisma.tenant.findUnique({ where: { id: tenantId } }),
  ]);

  return NextResponse.json({ ok: true, data: { orders, menuItems, tenant } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = orderPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid order request" }, { status: 400 });
  }

  const { tenantId, role } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "CREATE_ORDER" && role === "KITCHEN_STAFF") {
      return NextResponse.json({ ok: false, error: "Kitchen staff cannot create customer orders" }, { status: 403 });
    }
    if (data.action === "ADVANCE_STATUS") {
      const updated = await advanceOrderStatus(tenantId, data.orderId, data.status);
      return NextResponse.json({ ok: true, data: updated });
    }
    if (data.action === "MARK_KOT_PRINTED") {
      await prisma.order.updateMany({
        where: { id: data.orderId, tenantId },
        data: { kotPrintedAt: new Date() },
      });
      return NextResponse.json({ ok: true });
    }
    if (data.action === "CREATE_ORDER") {
      const menuItems = await prisma.menuItem.findMany({
        where: { tenantId, isAvailable: true },
      });
      const resolvedItems = data.items.map((it) => {
        const matched = it.menuItemId
          ? menuItems.find((m) => m.id === it.menuItemId)
          : menuItems.find((m) => m.name.toLowerCase() === it.itemName.toLowerCase());
        if (it.menuItemId && !matched) {
          throw new Error("Selected menu item not found for this restaurant");
        }
        return {
          ...it,
          menuItemId: matched?.id,
          itemName: matched?.name ?? it.itemName,
          unitPrice: matched ? matched.price : it.unitPrice,
        };
      });
      const created = await ingestExternalOrder({
        tenantId,
        channel: data.channel,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        deliveryAddress: data.deliveryAddress,
        fulfillmentType: data.fulfillmentType,
        items: resolvedItems,
      });
      return NextResponse.json({ ok: true, data: created });
    }
    return NextResponse.json({ ok: false, error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Order error" },
      { status: 400 },
    );
  }
}
