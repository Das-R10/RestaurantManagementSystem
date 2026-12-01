import React, { Suspense } from "react";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { getKdsWorkspaceData } from "@/lib/services/kds";
import { KdsClient } from "@/components/foh/kds-client";

async function KdsContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "KITCHEN_STAFF"]);
  const { tenant, settings, stations, tickets, menuItems } = await getKdsWorkspaceData(ctx.tenantId);
  if (!tenant) return null;

  const canReopen =
    ctx.role === "OWNER" ||
    ctx.role === "SUPER_ADMIN" ||
    ctx.role === "MANAGER" ||
    Boolean(ctx.employeeProfile?.canReopenKds);
  const canConfigureStations =
    ctx.role === "OWNER" || ctx.role === "SUPER_ADMIN" || ctx.role === "MANAGER";

  return (
    <KdsClient
      tenantName={tenant.name}
      userName={ctx.session.name}
      role={ctx.role}
      printerType={settings?.defaultPrinterType ?? "BROWSER"}
      canReopen={canReopen}
      canConfigureStations={canConfigureStations}
      stations={stations.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        printerName: s.printerName,
      }))}
      menuItems={menuItems.map((m) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        stationIds: m.stationLinks.map((l) => l.kitchenStationId),
      }))}
      tickets={tickets.map((t) => ({
        id: t.id,
        orderId: t.orderId,
        ticketNumber: t.ticketNumber,
        stationId: t.kitchenStationId,
        stationCode: t.kitchenStation.code,
        stationName: t.kitchenStation.name,
        status: t.status,
        priority: t.priority,
        isDelayed: t.isDelayed,
        printCount: t.printCount,
        createdAt: t.createdAt.toISOString(),
        orderNumber: t.order.orderNumber,
        channel: t.order.channel,
        fulfillmentType: t.order.fulfillmentType,
        tableCode: t.order.tableCodeSnapshot,
        guestCount: t.order.guestCount,
        waiterName: t.order.waiterName,
        orderNotes: t.order.notes,
        items: t.items.map((i) => ({
          id: i.id,
          itemName: i.itemName,
          quantity: i.quantity,
          modifiers: i.modifiers,
          notes: i.notes,
          status: i.status,
        })),
      }))}
    />
  );
}

export default function KdsPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <KdsContent />
      </Suspense>
    </AppShell>
  );
}
