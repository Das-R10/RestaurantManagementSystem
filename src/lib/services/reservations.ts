import { prisma } from "@/lib/db";
import { dispatchWhatsAppMessage } from "@/lib/messaging/whatsapp";
import { formatTimeShort } from "@/lib/format";
import type { FloorTable, ReservationSource, ReservationStatus } from "@prisma/client";

const BLOCKING_STATUSES: ReservationStatus[] = [
  "HELD",
  "WAITING_CONFIRM",
  "CONFIRMED",
  "SEATED",
];

function windowsOverlap(startA: Date, durA: number, startB: Date, durB: number): boolean {
  const endA = startA.getTime() + durA * 60_000;
  const endB = startB.getTime() + durB * 60_000;
  return startA.getTime() < endB && startB.getTime() < endA;
}

export async function checkAvailability(
  tenantId: string,
  reservationAt: Date,
  partySize: number,
  durationMinutes?: number,
) {
  const settings = await prisma.tenantSettings.findUnique({ where: { tenantId } });
  const duration = durationMinutes ?? settings?.tableTurnoverMinutes ?? 90;

  const [tables, existingReservations] = await Promise.all([
    prisma.floorTable.findMany({
      where: { tenantId, isActive: true, capacity: { gte: partySize } },
      orderBy: [{ capacity: "asc" }, { code: "asc" }],
    }),
    prisma.reservation.findMany({
      where: {
        tenantId,
        status: { in: BLOCKING_STATUSES },
        reservationAt: {
          gte: new Date(reservationAt.getTime() - 4 * 60 * 60_000),
          lte: new Date(reservationAt.getTime() + 4 * 60 * 60_000),
        },
      },
    }),
  ]);

  const availableTables = tables.filter((table) => {
    const hasConflict = existingReservations.some(
      (res) =>
        res.floorTableId === table.id &&
        windowsOverlap(reservationAt, duration, res.reservationAt, res.durationMinutes),
    );
    return !hasConflict;
  });

  return {
    available: availableTables.length > 0,
    bestFitTable: availableTables[0] ?? null,
    availableTables,
    durationMinutes: duration,
  };
}

export async function holdBestFitTable(
  tenantId: string,
  reservationAt: Date,
  partySize: number,
): Promise<FloorTable | null> {
  const result = await checkAvailability(tenantId, reservationAt, partySize);
  if (!result.bestFitTable) return null;

  await prisma.floorTable.updateMany({
    where: { id: result.bestFitTable.id, tenantId },
    data: { status: "HELD" },
  });

  return result.bestFitTable;
}

export async function createReservation(input: {
  tenantId: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  reservationAt: Date;
  floorTableId?: string;
  source?: ReservationSource;
  notes?: string;
}) {
  const settings = await prisma.tenantSettings.findUnique({
    where: { tenantId: input.tenantId },
  });
  const duration = settings?.tableTurnoverMinutes ?? 90;

  return prisma.$transaction(async (tx) => {
    let targetTable: FloorTable | null = null;

    if (input.floorTableId) {
      targetTable = await tx.floorTable.findFirst({
        where: { id: input.floorTableId, tenantId: input.tenantId, isActive: true },
      });
      if (!targetTable) {
        throw new Error("Selected table not found for this venue.");
      }
      if (targetTable.capacity < input.partySize) {
        throw new Error(`Table ${targetTable.code} seats ${targetTable.capacity}, too small for ${input.partySize}.`);
      }
    } else {
      const candidateTables = await tx.floorTable.findMany({
        where: {
          tenantId: input.tenantId,
          isActive: true,
          capacity: { gte: input.partySize },
        },
        orderBy: [{ capacity: "asc" }, { code: "asc" }],
      });

      const nearbyReservations = await tx.reservation.findMany({
        where: {
          tenantId: input.tenantId,
          status: { in: BLOCKING_STATUSES },
          reservationAt: {
            gte: new Date(input.reservationAt.getTime() - 4 * 60 * 60_000),
            lte: new Date(input.reservationAt.getTime() + 4 * 60 * 60_000),
          },
        },
      });

      targetTable =
        candidateTables.find(
          (table) =>
            !nearbyReservations.some(
              (r) =>
                r.floorTableId === table.id &&
                windowsOverlap(input.reservationAt, duration, r.reservationAt, r.durationMinutes),
            ),
        ) ?? null;
    }

    if (!targetTable) {
      throw new Error("No available table matches that party size and time slot.");
    }

    // Double-booking guard inside transaction
    const conflicts = await tx.reservation.findMany({
      where: {
        tenantId: input.tenantId,
        floorTableId: targetTable.id,
        status: { in: BLOCKING_STATUSES },
        reservationAt: {
          gte: new Date(input.reservationAt.getTime() - 4 * 60 * 60_000),
          lte: new Date(input.reservationAt.getTime() + 4 * 60 * 60_000),
        },
      },
    });

    const overlapping = conflicts.find((c) =>
      windowsOverlap(input.reservationAt, duration, c.reservationAt, c.durationMinutes),
    );
    if (overlapping) {
      throw new Error(`Table ${targetTable.code} is already booked in that time window.`);
    }

    const customer = await tx.customer.upsert({
      where: {
        tenantId_phone: {
          tenantId: input.tenantId,
          phone: input.guestPhone.trim(),
        },
      },
      update: {
        name: input.guestName,
        visitCount: { increment: 1 },
        lastVisitAt: new Date(),
      },
      create: {
        tenantId: input.tenantId,
        name: input.guestName,
        phone: input.guestPhone.trim(),
        segment: "NEW",
        visitCount: 1,
        lastVisitAt: new Date(),
      },
    });

    const reservation = await tx.reservation.create({
      data: {
        tenantId: input.tenantId,
        customerId: customer.id,
        floorTableId: targetTable.id,
        guestName: input.guestName,
        guestPhone: input.guestPhone.trim(),
        partySize: input.partySize,
        reservationAt: input.reservationAt,
        durationMinutes: duration,
        status: "CONFIRMED",
        source: input.source ?? "WHATSAPP_AI",
        confirmedAt: new Date(),
        notes: input.notes,
      },
      include: { floorTable: true },
    });

    await tx.floorTable.updateMany({
      where: { id: targetTable.id, tenantId: input.tenantId },
      data: { status: "CONFIRMED" },
    });

    return reservation;
  });
}

export async function sendPreBookingPings(tenantId: string) {
  const [tenant, settings] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId } }),
  ]);
  if (!tenant) throw new Error("Tenant not found");

  const pingWindowHours = settings?.preBookingPingHours ?? 2;
  const horizon = new Date(Date.now() + pingWindowHours * 60 * 60_000);

  const candidates = await prisma.reservation.findMany({
    where: {
      tenantId,
      status: "CONFIRMED",
      pingSentAt: null,
      reservationAt: { gte: new Date(), lte: horizon },
    },
    include: { floorTable: true },
  });

  for (const res of candidates) {
    await prisma.reservation.updateMany({
      where: { id: res.id, tenantId },
      data: { status: "WAITING_CONFIRM", pingSentAt: new Date() },
    });

    const timeStr = formatTimeShort(res.reservationAt, tenant.timezone);
    await dispatchWhatsAppMessage({
      tenantId,
      customerPhone: res.guestPhone,
      customerName: res.guestName,
      senderType: "SYSTEM",
      toolUsed: "pre_booking_ping",
      body: `Hi ${res.guestName}! Quick check-in before your ${timeStr} booking (Table ${res.floorTable?.code ?? "assigned"}, ${res.partySize} pax) at ${tenant.name}. Reply YES to confirm or CANCEL to release.`,
    });
  }

  return { pingedCount: candidates.length };
}

export async function processNoShowTimeoutAndBackfill(tenantId: string, specificReservationId?: string) {
  const [tenant, settings] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId } }),
  ]);
  if (!tenant) throw new Error("Tenant not found");

  const graceMinutes = settings?.noShowGraceMinutes ?? 45;
  const cutoff = new Date(Date.now() - graceMinutes * 60_000);

  const timedOutReservations = await prisma.reservation.findMany({
    where: {
      tenantId,
      ...(specificReservationId
        ? { id: specificReservationId }
        : {
            status: "WAITING_CONFIRM",
            pingSentAt: { lte: cutoff },
          }),
    },
    include: { floorTable: true },
    orderBy: { reservationAt: "asc" },
  });

  const results: Array<{
    reservationId: string;
    tableCode: string | null;
    waitlistOfferedTo: string | null;
    waitlistEntryId: string | null;
  }> = [];

  for (const res of timedOutReservations) {
    await prisma.reservation.updateMany({
      where: { id: res.id, tenantId },
      data: { status: "NO_REPLY" },
    });

    if (res.floorTableId) {
      await prisma.floorTable.updateMany({
        where: { id: res.floorTableId, tenantId },
        data: { status: "RELEASED" },
      });
    }

    let offeredGuest: string | null = null;
    let offeredWaitlistId: string | null = null;

    if (res.floorTable) {
      const waitlistMatches = await prisma.waitlistEntry.findMany({
        where: {
          tenantId,
          status: "WAITING",
          partySize: { lte: res.floorTable.capacity },
        },
        orderBy: [{ partySize: "desc" }, { createdAt: "asc" }],
      });

      const bestWaitlist = waitlistMatches[0];
      if (bestWaitlist) {
        await prisma.waitlistEntry.updateMany({
          where: { id: bestWaitlist.id, tenantId },
          data: {
            status: "TABLE_OFFERED",
            offeredTableId: res.floorTable.id,
            offeredAt: new Date(),
          },
        });

        await prisma.floorTable.updateMany({
          where: { id: res.floorTable.id, tenantId },
          data: { status: "HELD" },
        });

        const slotTime = formatTimeShort(res.reservationAt, tenant.timezone);
        await dispatchWhatsAppMessage({
          tenantId,
          customerPhone: bestWaitlist.guestPhone,
          customerName: bestWaitlist.guestName,
          senderType: "AI_AGENT",
          toolUsed: "waitlist_cascade_offer",
          body: `Table ${res.floorTable.code} just opened up for ${bestWaitlist.partySize} pax at ${slotTime} at ${tenant.name} — reply YES to claim!`,
        });

        offeredGuest = bestWaitlist.guestName;
        offeredWaitlistId = bestWaitlist.id;
      } else {
        await prisma.floorTable.updateMany({
          where: { id: res.floorTable.id, tenantId },
          data: { status: "AVAILABLE" },
        });
      }
    }

    results.push({
      reservationId: res.id,
      tableCode: res.floorTable?.code ?? null,
      waitlistOfferedTo: offeredGuest,
      waitlistEntryId: offeredWaitlistId,
    });
  }

  return { processedCount: results.length, results };
}

export async function claimWaitlistOffer(tenantId: string, waitlistEntryId: string) {
  const [tenant, entry] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.waitlistEntry.findFirst({
      where: { id: waitlistEntryId, tenantId },
      include: { offeredTable: true },
    }),
  ]);

  if (!tenant || !entry) {
    throw new Error("Waitlist entry not found for tenant.");
  }
  if (entry.status !== "TABLE_OFFERED" && entry.status !== "WAITING") {
    throw new Error(`Waitlist entry is already ${entry.status}.`);
  }

  const reservation = await createReservation({
    tenantId,
    guestName: entry.guestName,
    guestPhone: entry.guestPhone,
    partySize: entry.partySize,
    reservationAt: entry.desiredTime,
    floorTableId: entry.offeredTableId ?? undefined,
    source: "WAITLIST_BACKFILL",
    notes: "Claimed from automated waitlist backfill",
  });

  await prisma.waitlistEntry.updateMany({
    where: { id: entry.id, tenantId },
    data: {
      status: "CLAIMED",
      offeredReservationId: reservation.id,
    },
  });

  const slotTime = formatTimeShort(reservation.reservationAt, tenant.timezone);
  await dispatchWhatsAppMessage({
    tenantId,
    customerPhone: entry.guestPhone,
    customerName: entry.guestName,
    senderType: "AI_AGENT",
    toolUsed: "claim_waitlist_offer",
    body: `You're locked in! Table ${reservation.floorTable?.code ?? ""} for ${entry.partySize} pax at ${slotTime} is confirmed. Directions: ${tenant.mapsUrl}`,
  });

  return reservation;
}
