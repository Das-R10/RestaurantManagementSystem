import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ingestExternalOrder } from "@/lib/services/orders";
import { verifyTableQrToken } from "@/lib/services/qr";
import { generateInvoiceForOrder, settleInvoicePayment } from "@/lib/services/billing";

const storefrontOrderSchema = z.object({
  customerName: z.string().min(1),
  customerPhone: z.string().min(4),
  fulfillmentType: z.enum(["DINE_IN", "PICKUP", "DELIVERY"]),
  deliveryAddress: z.string().optional(),
  notes: z.string().optional(),
  tableCode: z.string().optional(),
  qrSig: z.string().optional(),
  payNowMethod: z.enum(["PAY_AT_COUNTER", "UPI_SANDBOX", "CARD_SANDBOX"]).default("PAY_AT_COUNTER"),
  clientIdempotencyKey: z.string().optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.string(),
        quantity: z.number().int().min(1).max(25),
        modifiers: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .min(1),
});

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await ctx.params;
  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    include: {
      menuItems: {
        where: { isAvailable: true },
        orderBy: [{ category: "asc" }, { name: "asc" }],
      },
    },
  });
  if (!tenant) {
    return NextResponse.json({ ok: false, error: "Restaurant storefront not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, data: tenant });
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ tenantSlug: string }> },
) {
  const { tenantSlug } = await ctx.params;
  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    include: { menuItems: true, settings: true },
  });
  if (!tenant || !tenant.isActive) {
    return NextResponse.json({ ok: false, error: "Restaurant storefront not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = storefrontOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid order details" }, { status: 400 });
  }

  const data = parsed.data;
  let verifiedTableId: string | undefined;

  // Enforce strict cryptographic table ownership on DINE_IN QR orders
  if (data.fulfillmentType === "DINE_IN") {
    const verification = await verifyTableQrToken(tenantSlug, data.tableCode, data.qrSig, false);
    if (!verification.valid) {
      return NextResponse.json(
        { ok: false, error: `QR verification failed: ${verification.reason}` },
        { status: 403 },
      );
    }
    verifiedTableId = verification.table.id;
  }

  const resolvedItems = data.items.map((reqItem) => {
    const menu = tenant.menuItems.find((m) => m.id === reqItem.menuItemId && m.isAvailable);
    if (!menu) throw new Error("Selected menu item not available");
    return {
      menuItemId: menu.id,
      itemName: menu.name,
      quantity: reqItem.quantity,
      unitPrice: menu.price,
      modifiers: reqItem.modifiers,
      notes: reqItem.notes,
    };
  });

  const requireApproval =
    data.fulfillmentType === "DINE_IN" && Boolean(tenant.settings?.requireQrOrderApproval);

  const order = await ingestExternalOrder({
    tenantId: tenant.id,
    channel: data.fulfillmentType === "DINE_IN" ? "QR_DINE_IN" : "DIRECT_WEB",
    floorTableId: verifiedTableId,
    requiresStaffApproval: requireApproval,
    clientIdempotencyKey: data.clientIdempotencyKey,
    customerName: data.customerName,
    customerPhone: data.customerPhone,
    fulfillmentType: data.fulfillmentType,
    deliveryAddress: data.fulfillmentType === "DELIVERY" ? data.deliveryAddress : undefined,
    notes: data.notes,
    items: resolvedItems,
  });

  if (data.payNowMethod !== "PAY_AT_COUNTER" && !requireApproval) {
    const invoice = await generateInvoiceForOrder({
      tenantId: tenant.id,
      orderId: order.id,
      issuedByUserId: "GUEST_STOREFRONT",
    });
    await settleInvoicePayment({
      tenantId: tenant.id,
      invoiceId: invoice.id,
      method: data.payNowMethod === "UPI_SANDBOX" ? "UPI" : "CARD",
      amount: invoice.totalAmount,
      processedByUserId: "GUEST_STOREFRONT",
    });
  }

  return NextResponse.json({ ok: true, data: order }, { status: 201 });
}
