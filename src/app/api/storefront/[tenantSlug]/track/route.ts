import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await ctx.params;
  const orderNumber = req.nextUrl.searchParams.get("orderNumber")?.trim();
  if (!orderNumber) {
    return NextResponse.json({ ok: false, error: "orderNumber is required" }, { status: 400 });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    select: { id: true, name: true, slug: true, currencySymbol: true },
  });
  if (!tenant) {
    return NextResponse.json({ ok: false, error: "Venue not found" }, { status: 404 });
  }

  const order = await prisma.order.findFirst({
    where: {
      tenantId: tenant.id,
      orderNumber: orderNumber.startsWith("#") ? orderNumber : `#${orderNumber}`,
    },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      fulfillmentType: true,
      tableCodeSnapshot: true,
      subtotal: true,
      total: true,
      pickupEta: true,
      createdAt: true,
      items: {
        select: {
          id: true,
          itemName: true,
          quantity: true,
          modifiers: true,
          itemStatus: true,
        },
      },
    },
  });

  if (!order) {
    return NextResponse.json({ ok: false, error: "Order not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, data: { tenant, order } });
}
