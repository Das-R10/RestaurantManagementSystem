import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { InventoryClient } from "@/components/boh/inventory-client";

import { EXECUTIVE_ROLES } from "@/lib/rbac";

async function InventoryContent() {
  const ctx = await requirePageAuth(EXECUTIVE_ROLES);
  const [tenant, ingredients, purchaseOrders, todayOrdersCount] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.ingredient.findMany({
      where: { tenantId: ctx.tenantId },
      include: { supplier: true },
      orderBy: { name: "asc" },
    }),
    prisma.purchaseOrder.findMany({
      where: { tenantId: ctx.tenantId },
      include: { supplier: true, items: { include: { ingredient: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.order.count({ where: { tenantId: ctx.tenantId } }),
  ]);
  if (!tenant) return null;

  return (
    <InventoryClient
      currencySymbol={tenant.currencySymbol}
      todayOrdersCount={todayOrdersCount}
      ingredients={ingredients.map((i) => ({
        id: i.id,
        name: i.name,
        unit: i.unit,
        currentStock: i.currentStock,
        parLevel: i.parLevel,
        reorderThresholdPct: i.reorderThresholdPct,
        supplierName: i.supplier?.name ?? null,
      }))}
      purchaseOrders={purchaseOrders.map((po) => ({
        id: po.id,
        poNumber: po.poNumber,
        status: po.status,
        totalEstimatedCost: po.totalEstimatedCost,
        supplierName: po.supplier.name,
        notes: po.notes,
        items: po.items.map((pi) => ({
          id: pi.id,
          ingredientName: pi.ingredient.name,
          quantity: pi.quantity,
          unit: pi.unit,
          estimatedCost: pi.estimatedCost,
        })),
      }))}
    />
  );
}

export default function InventoryPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <InventoryContent />
      </Suspense>
    </AppShell>
  );
}
