import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { MenuBomSettingsClient } from "@/components/settings/settings-views";

import { EXECUTIVE_ROLES } from "@/lib/rbac";

async function MenuSettingsContent() {
  const ctx = await requirePageAuth(EXECUTIVE_ROLES, "canEditMenu");
  const [tenant, menuItems, ingredients] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.menuItem.findMany({
      where: { tenantId: ctx.tenantId },
      include: { recipeBomItems: { include: { ingredient: true } } },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
    prisma.ingredient.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { name: "asc" },
    }),
  ]);
  if (!tenant) return null;

  return (
    <MenuBomSettingsClient
      currencySymbol={tenant.currencySymbol}
      ingredients={ingredients.map((i) => ({ id: i.id, name: i.name, unit: i.unit }))}
      menuItems={menuItems.map((m) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        price: m.price,
        bom: m.recipeBomItems.map((b) => ({
          id: b.id,
          ingredientId: b.ingredientId,
          ingredientName: b.ingredient.name,
          quantityPerUnit: b.quantityPerUnit,
          unit: b.ingredient.unit,
        })),
      }))}
    />
  );
}

export default function MenuSettingsPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <MenuSettingsContent />
      </Suspense>
    </AppShell>
  );
}
