import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { WaitlistClient } from "@/components/foh/waitlist-client";

async function WaitlistContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  const [tenant, settings, reservations, waitlist] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId } }),
    prisma.reservation.findMany({
      where: { tenantId: ctx.tenantId },
      include: { floorTable: true },
      orderBy: { reservationAt: "asc" },
    }),
    prisma.waitlistEntry.findMany({
      where: { tenantId: ctx.tenantId },
      include: { offeredTable: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  if (!tenant) return null;

  return (
    <WaitlistClient
      timezone={tenant.timezone}
      pingHours={settings?.preBookingPingHours ?? 2}
      graceMinutes={settings?.noShowGraceMinutes ?? 45}
      reservations={reservations.map((r) => ({
        id: r.id,
        guestName: r.guestName,
        guestPhone: r.guestPhone,
        partySize: r.partySize,
        reservationAt: r.reservationAt.toISOString(),
        status: r.status,
        pingSentAt: r.pingSentAt?.toISOString() ?? null,
        tableCode: r.floorTable?.code ?? null,
      }))}
      waitlist={waitlist.map((w) => ({
        id: w.id,
        guestName: w.guestName,
        guestPhone: w.guestPhone,
        partySize: w.partySize,
        desiredTime: w.desiredTime.toISOString(),
        status: w.status,
        offeredTableCode: w.offeredTable?.code ?? null,
        notes: w.notes,
      }))}
    />
  );
}

export default function WaitlistPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <WaitlistContent />
      </Suspense>
    </AppShell>
  );
}
