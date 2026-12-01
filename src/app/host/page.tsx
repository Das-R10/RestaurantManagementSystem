import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { HostClient } from "@/components/host/host-client";

async function HostContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  const { tenantId } = ctx;

  const [tenant, settings, tables, reservations, waitlist, waiters, users] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId } }),
    prisma.floorTable.findMany({ where: { tenantId, isActive: true }, orderBy: { code: "asc" } }),
    prisma.reservation.findMany({
      where: { tenantId },
      include: { floorTable: true },
      orderBy: { reservationAt: "asc" },
    }),
    prisma.waitlistEntry.findMany({
      where: { tenantId, status: { in: ["WAITING", "TABLE_OFFERED"] } },
      include: { offeredTable: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findMany({
      where: { tenantId, isActive: true, role: { in: ["WAITER", "MANAGER"] } },
      select: { id: true, name: true, role: true },
    }),
    prisma.user.findMany({
      where: { tenantId, isActive: true },
      select: { id: true, name: true },
    }),
  ]);

  if (!tenant) return null;
  const userMap = new Map(users.map((u) => [u.id, u.name]));

  return (
    <HostClient
      tenantName={tenant.name}
      timezone={tenant.timezone}
      turnoverMinutes={settings?.tableTurnoverMinutes ?? 90}
      tables={tables.map((t) => ({
        id: t.id,
        code: t.code,
        zone: t.zone,
        capacity: t.capacity,
        status: t.status,
        activeGuestCount: t.activeGuestCount,
        occupiedSince: t.occupiedSince?.toISOString() ?? null,
        assignedWaiterName: t.assignedWaiterId ? userMap.get(t.assignedWaiterId) ?? null : null,
      }))}
      reservations={reservations.map((r) => ({
        id: r.id,
        guestName: r.guestName,
        guestPhone: r.guestPhone,
        partySize: r.partySize,
        reservationAt: r.reservationAt.toISOString(),
        status: r.status,
        source: r.source,
        floorTableId: r.floorTableId,
        floorTableCode: r.floorTable?.code ?? null,
      }))}
      waitlist={waitlist.map((w) => ({
        id: w.id,
        guestName: w.guestName,
        guestPhone: w.guestPhone,
        partySize: w.partySize,
        desiredTime: w.desiredTime.toISOString(),
        status: w.status,
        offeredTableCode: w.offeredTable?.code ?? null,
      }))}
      waiters={waiters}
    />
  );
}

export default function HostPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <HostContent />
      </Suspense>
    </AppShell>
  );
}
