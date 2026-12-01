import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { SuperAdminClient } from "@/components/super-admin/super-admin-client";

async function SuperAdminContent() {
  await requirePageAuth(["SUPER_ADMIN"]);

  const tenants = await prisma.tenant.findMany({
    include: {
      settings: {
        select: { autopilotEnabled: true, whatsappMode: true, enabledChannels: true },
      },
      _count: {
        select: { users: true, orders: true, reservations: true, floorTables: true, actionItems: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return (
    <SuperAdminClient
      tenants={tenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        venueType: t.venueType,
        currency: t.currency,
        currencySymbol: t.currencySymbol,
        timezone: t.timezone,
        isActive: t.isActive,
        autopilotEnabled: t.settings?.autopilotEnabled ?? true,
        whatsappMode: t.settings?.whatsappMode ?? "SANDBOX",
        usersCount: t._count.users,
        ordersCount: t._count.orders,
        reservationsCount: t._count.reservations,
        tablesCount: t._count.floorTables,
        actionsCount: t._count.actionItems,
      }))}
    />
  );
}

export default function SuperAdminPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <SuperAdminContent />
      </Suspense>
    </AppShell>
  );
}
