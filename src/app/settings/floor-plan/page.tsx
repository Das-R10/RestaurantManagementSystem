import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { FloorPlanBuilderClient } from "@/components/settings/settings-views";

import { EXECUTIVE_ROLES } from "@/lib/rbac";

async function FloorSettingsContent() {
  const ctx = await requirePageAuth(EXECUTIVE_ROLES, "canManageSettings");
  const [settings, tables] = await Promise.all([
    prisma.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId } }),
    prisma.floorTable.findMany({
      where: { tenantId: ctx.tenantId, isActive: true },
      orderBy: { code: "asc" },
    }),
  ]);

  return (
    <FloorPlanBuilderClient
      tables={tables.map((t) => ({
        id: t.id,
        code: t.code,
        zone: t.zone,
        capacity: t.capacity,
      }))}
      turnoverMinutes={settings?.tableTurnoverMinutes ?? 90}
      openHour={settings?.serviceOpenHour ?? 8}
      closeHour={settings?.serviceCloseHour ?? 23}
    />
  );
}

export default function FloorPlanSettingsPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <FloorSettingsContent />
      </Suspense>
    </AppShell>
  );
}
