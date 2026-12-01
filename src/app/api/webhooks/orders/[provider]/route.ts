import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ingestExternalOrder } from "@/lib/services/orders";
import type { OrderChannel } from "@prisma/client";

const PROVIDER_MAP: Record<string, OrderChannel> = {
  zomato: "ZOMATO",
  swiggy: "SWIGGY",
  grabfood: "GRABFOOD",
  foodpanda: "FOODPANDA",
  ubereats: "UBEREATS",
  direct: "DIRECT_WEB",
  "direct-web": "DIRECT_WEB",
};

const webhookOrderSchema = z.object({
  tenantSlug: z.string().min(1),
  externalOrderId: z.string().optional(),
  customerName: z.string().min(1),
  customerPhone: z.string().min(4),
  deliveryAddress: z.string().optional(),
  fulfillmentType: z.enum(["DELIVERY", "PICKUP", "DINE_IN"]).default("DELIVERY"),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        itemName: z.string().min(1),
        quantity: z.number().int().min(1),
        unitPrice: z.number().min(0),
        modifiers: z.string().optional(),
      }),
    )
    .min(1),
});

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ provider: string }> },
) {
  const { provider } = await ctx.params;
  const channel = PROVIDER_MAP[provider.toLowerCase()];
  if (!channel) {
    return NextResponse.json({ ok: false, error: `Unsupported provider: ${provider}` }, { status: 400 });
  }

  const body = await req.json();
  const parsed = webhookOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid webhook order payload" }, { status: 400 });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { slug: parsed.data.tenantSlug },
    include: { settings: true },
  });
  if (!tenant) {
    return NextResponse.json({ ok: false, error: "Tenant not found" }, { status: 404 });
  }

  const secretHeader = req.headers.get("x-webhook-secret");
  const expectedSecret = tenant.settings?.webhookSecret;
  const requireSecretHeader = process.env.NODE_ENV === "production";
  if (
    expectedSecret &&
    ((requireSecretHeader && !secretHeader) || (secretHeader && secretHeader !== expectedSecret))
  ) {
    return NextResponse.json({ ok: false, error: "Invalid webhook signature" }, { status: 401 });
  }

  const order = await ingestExternalOrder({
    tenantId: tenant.id,
    channel,
    externalOrderId: parsed.data.externalOrderId,
    customerName: parsed.data.customerName,
    customerPhone: parsed.data.customerPhone,
    deliveryAddress: parsed.data.deliveryAddress,
    fulfillmentType: parsed.data.fulfillmentType,
    notes: parsed.data.notes,
    items: parsed.data.items,
  });

  return NextResponse.json({ ok: true, data: order }, { status: 201 });
}
