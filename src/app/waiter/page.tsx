import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { WaiterClient } from "@/components/waiter/waiter-client";

async function WaiterContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER"]);
  const { tenantId, userId, role, employeeProfile } = ctx;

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
      select: { id: true, name: true },
    }),
  ]);

  if (!tenant) return null;

  const userNameMap = new Map(users.map((u) => [u.id, u.name]));
  const maxDiscountPct =
    role === "OWNER" || role === "SUPER_ADMIN"
      ? 50
      : role === "MANAGER"
        ? Math.max(employeeProfile?.maxDiscountPct ?? 25, 25)
        : employeeProfile?.maxDiscountPct ?? 0;
  const canMergeTables =
    role === "OWNER" ||
    role === "SUPER_ADMIN" ||
    role === "MANAGER" ||
    Boolean(employeeProfile?.canMergeTables);

  return (
    <WaiterClient
      tenantId={tenant.id}
      tenantName={tenant.name}
      currencySymbol={tenant.currencySymbol}
      waiter={{
        userId,
        name: ctx.session.name,
        section: employeeProfile?.section ?? "ALL",
        maxDiscountPct,
        canMergeTables,
      }}
      tables={tables.map((t) => ({
        id: t.id,
        code: t.code,
        zone: t.zone,
        section: t.section,
        capacity: t.capacity,
        status: t.status,
        activeGuestCount: t.activeGuestCount,
        occupiedSince: t.occupiedSince?.toISOString() ?? null,
        assignedWaiterId: t.assignedWaiterId,
        assignedWaiterName: t.assignedWaiterId ? userNameMap.get(t.assignedWaiterId) ?? null : null,
      }))}
      menuItems={menuItems.map((m) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        price: m.price,
        description: m.description,
        imageUrl: m.imageUrl,
        modifiers: Array.isArray(m.modifiersJson) ? (m.modifiersJson as string[]) : [],
      }))}
      activeOrders={activeOrders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        channel: o.channel,
        floorTableId: o.floorTableId,
        tableCodeSnapshot: o.tableCodeSnapshot,
        waiterUserId: o.waiterUserId,
        waiterName: o.waiterName,
        customerName: o.customerName,
        status: o.status,
        subtotal: o.subtotal,
        total: o.total,
        createdAt: o.createdAt.toISOString(),
        items: o.items.map((i) => ({
          id: i.id,
          itemName: i.itemName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          modifiers: i.modifiers,
          notes: i.notes,
          itemStatus: i.itemStatus,
        })),
      }))}
    />
  );
}

export default function WaiterPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <WaiterContent />
      </Suspense>
    </AppShell>
  );
}
