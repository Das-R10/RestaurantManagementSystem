import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { ReservationsClient } from "@/components/foh/reservations-client";

async function ReservationsContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  const [tenant, tables, reservations, threads] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.floorTable.findMany({
      where: { tenantId: ctx.tenantId, isActive: true },
      orderBy: { code: "asc" },
    }),
    prisma.reservation.findMany({
      where: { tenantId: ctx.tenantId },
      include: { floorTable: true },
      orderBy: { reservationAt: "asc" },
    }),
    prisma.conversationThread.findMany({
      where: { tenantId: ctx.tenantId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
      orderBy: { lastMessageAt: "desc" },
    }),
  ]);

  if (!tenant) return null;

  return (
    <ReservationsClient
      timezone={tenant.timezone}
      mapsUrl={tenant.mapsUrl}
      tables={tables.map((t) => ({
        id: t.id,
        code: t.code,
        zone: t.zone,
        capacity: t.capacity,
        status: t.status,
      }))}
      reservations={reservations.map((r) => ({
        id: r.id,
        guestName: r.guestName,
        guestPhone: r.guestPhone,
        partySize: r.partySize,
        reservationAt: r.reservationAt.toISOString(),
        status: r.status,
        source: r.source,
        notes: r.notes,
        floorTable: r.floorTable
          ? {
              id: r.floorTable.id,
              code: r.floorTable.code,
              zone: r.floorTable.zone,
              capacity: r.floorTable.capacity,
            }
          : null,
      }))}
      threads={threads.map((th) => ({
        id: th.id,
        customerPhone: th.customerPhone,
        customerName: th.customerName,
        autopilotEnabled: th.autopilotEnabled,
        lastMessageAt: th.lastMessageAt.toISOString(),
        messages: th.messages.map((m) => ({
          id: m.id,
          direction: m.direction,
          senderType: m.senderType,
          body: m.body,
          toolUsed: m.toolUsed,
          createdAt: m.createdAt.toISOString(),
        })),
      }))}
    />
  );
}

export default function ReservationsPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <ReservationsContent />
      </Suspense>
    </AppShell>
  );
}
