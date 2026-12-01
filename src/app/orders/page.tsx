import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { OrdersClient } from "@/components/foh/orders-client";

import { EXECUTIVE_ROLES } from "@/lib/rbac";

async function OrdersContent() {
  const ctx = await requirePageAuth(EXECUTIVE_ROLES);
  const [tenant, orders] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.order.findMany({
      where: { tenantId: ctx.tenantId },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  if (!tenant) return null;

  return (
    <OrdersClient
      currencySymbol={tenant.currencySymbol}
      timezone={tenant.timezone}
      tenantSlug={tenant.slug}
      tenantName={tenant.name}
      orders={orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        channel: o.channel,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        deliveryAddress: o.deliveryAddress,
        fulfillmentType: o.fulfillmentType,
        status: o.status,
        total: o.total,
        pickupEta: o.pickupEta?.toISOString() ?? null,
        bomDeducted: o.bomDeducted,
        createdAt: o.createdAt.toISOString(),
        items: o.items.map((i) => ({
          id: i.id,
          itemName: i.itemName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          modifiers: i.modifiers,
        })),
      }))}
    />
  );
}

export default function OrdersPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <OrdersContent />
      </Suspense>
    </AppShell>
  );
}
