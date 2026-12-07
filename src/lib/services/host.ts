import { prisma } from "@/lib/db";
import { publishOutboxEvent } from "@/lib/services/events";
import { checkAvailability, processNoShowTimeoutAndBackfill } from "@/lib/services/reservations";

export async function seatWalkInGuest(input: {
  tenantId: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  floorTableId?: string;
  waiterUserId?: string;
  actorUserId: string;
  notes?: string;
}) {
  const now = new Date();
  let table = input.floorTableId
    ? await prisma.floorTable.findFirst({
        where: { id: input.floorTableId, tenantId: input.tenantId, isActive: true },
      })
    : null;

  if (table && table.status !== "AVAILABLE" && table.status !== "RELEASED") {
    throw new Error(`Table ${table.code} is currently ${table.status}.`);
  }

  if (!table) {
    const avail = await checkAvailability(input.tenantId, now, input.partySize);
    const immediateFree = avail.availableTables.find(
      (t) => t.status === "AVAILABLE" || t.status === "RELEASED",
    );
    table = immediateFree ?? null;
  }

  if (!table) {
    const waitlistEntry = await prisma.waitlistEntry.create({
      data: {
        tenantId: input.tenantId,
        guestName: input.guestName.trim(),
        guestPhone: input.guestPhone.trim(),
        partySize: input.partySize,
        desiredTime: now,
        status: "WAITING",
        notes: input.notes ?? "Added to walk-in waitlist by Host (no table available)",
      },
    });
    return { seated: false, waitlisted: true, waitlistEntry };
  }

  if (input.waiterUserId) {
    const validWaiter = await prisma.user.findFirst({
      where: {
        id: input.waiterUserId,
        isActive: true,
        OR: [{ tenantId: input.tenantId }, { memberships: { some: { tenantId: input.tenantId, isActive: true } } }],
      },
      select: { id: true },
    });
    if (!validWaiter) {
      throw new Error("Assigned waiter does not belong to this restaurant.");
    }
  }

  const targetTable = table;
  const reservation = await prisma.$transaction(async (tx) => {
    const res = await tx.reservation.create({
      data: {
        tenantId: input.tenantId,
        floorTableId: targetTable.id,
        guestName: input.guestName.trim(),
        guestPhone: input.guestPhone.trim(),
        partySize: input.partySize,
        reservationAt: now,
        status: "SEATED",
        source: "MANUAL",
        confirmedAt: now,
        notes: input.notes ?? "Walk-in seated by Host",
      },
    });

    await tx.floorTable.updateMany({
      where: { id: targetTable.id, tenantId: input.tenantId },
      data: {
        status: "OCCUPIED",
        activeGuestCount: input.partySize,
        occupiedSince: now,
        ...(input.waiterUserId ? { assignedWaiterId: input.waiterUserId } : {}),
      },
    });

    if (input.waiterUserId) {
      await tx.tableAssignment.updateMany({
        where: { tenantId: input.tenantId, floorTableId: targetTable.id, isActive: true },
        data: { isActive: false, releasedAt: now },
      });
      await tx.tableAssignment.create({
        data: {
          tenantId: input.tenantId,
          floorTableId: targetTable.id,
          waiterUserId: input.waiterUserId,
          isActive: true,
        },
      });
    }

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "host.walkin.seated",
      aggregateType: "FloorTable",
      aggregateId: targetTable.id,
      payload: {
        floorTableId: targetTable.id,
        code: targetTable.code,
        guestName: input.guestName.trim(),
        partySize: input.partySize,
      },
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "waiter.alert",
      aggregateType: "FloorTable",
      aggregateId: targetTable.id,
      payload: {
        message: `Host seated ${input.guestName.trim()} (${input.partySize}p) at Table ${targetTable.code}`,
        floorTableId: targetTable.id,
      },
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "table.updated",
      aggregateType: "FloorTable",
      aggregateId: targetTable.id,
      payload: { floorTableId: targetTable.id, code: targetTable.code, status: "OCCUPIED" },
    });

    return res;
  });

  return { seated: true, waitlisted: false, table: targetTable, reservation };
}

export async function updateHostReservation(input: {
  tenantId: string;
  reservationId: string;
  action: "CHECK_IN_SEAT" | "UPDATE_DETAILS" | "CANCEL" | "NO_SHOW";
  floorTableId?: string;
  partySize?: number;
  reservationAt?: string;
  waiterUserId?: string;
}) {
  const res = await prisma.reservation.findFirst({
    where: { id: input.reservationId, tenantId: input.tenantId },
    include: { floorTable: true },
  });
  if (!res) throw new Error("Reservation not found for venue.");

  if (input.action === "NO_SHOW") {
    return processNoShowTimeoutAndBackfill(input.tenantId, res.id);
  }

  if (input.action === "CANCEL") {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.reservation.update({
        where: { id: res.id },
        data: { status: "CANCELLED" },
      });
      if (res.floorTableId) {
        await tx.floorTable.updateMany({
          where: { id: res.floorTableId, tenantId: input.tenantId },
          data: { status: "AVAILABLE", activeGuestCount: null, occupiedSince: null },
        });
        await publishOutboxEvent(tx, {
          tenantId: input.tenantId,
          topic: "table.updated",
          aggregateType: "FloorTable",
          aggregateId: res.floorTableId,
          payload: { tableId: res.floorTableId, status: "AVAILABLE" },
        });
      }
      return updated;
    });
  }

  if (input.action === "UPDATE_DETAILS") {
    const nextTableId = input.floorTableId || res.floorTableId;
    return prisma.$transaction(async (tx) => {
      if (input.floorTableId && res.floorTableId && input.floorTableId !== res.floorTableId) {
        await tx.floorTable.updateMany({
          where: { id: res.floorTableId, tenantId: input.tenantId },
          data: { status: "AVAILABLE" },
        });
        await tx.floorTable.updateMany({
          where: { id: input.floorTableId, tenantId: input.tenantId },
          data: { status: "CONFIRMED" },
        });
      }
      const updated = await tx.reservation.update({
        where: { id: res.id },
        data: {
          ...(input.partySize ? { partySize: input.partySize } : {}),
          ...(input.reservationAt ? { reservationAt: new Date(input.reservationAt) } : {}),
          ...(nextTableId ? { floorTableId: nextTableId } : {}),
        },
        include: { floorTable: true },
      });
      if (nextTableId) {
        await publishOutboxEvent(tx, {
          tenantId: input.tenantId,
          topic: "table.updated",
          aggregateType: "FloorTable",
          aggregateId: nextTableId,
          payload: { tableId: nextTableId },
        });
      }
      return updated;
    });
  }

  if (input.waiterUserId) {
    const validWaiter = await prisma.user.findFirst({
      where: {
        id: input.waiterUserId,
        isActive: true,
        OR: [{ tenantId: input.tenantId }, { memberships: { some: { tenantId: input.tenantId, isActive: true } } }],
      },
      select: { id: true },
    });
    if (!validWaiter) {
      throw new Error("Assigned waiter does not belong to this restaurant.");
    }
  }

  // CHECK_IN_SEAT
  const tableId = input.floorTableId ?? res.floorTableId;
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const updated = await tx.reservation.update({
      where: { id: res.id },
      data: {
        status: "SEATED",
        confirmedAt: res.confirmedAt ?? now,
        ...(tableId ? { floorTableId: tableId } : {}),
      },
      include: { floorTable: true },
    });

    if (tableId) {
      await tx.floorTable.updateMany({
        where: { id: tableId, tenantId: input.tenantId },
        data: {
          status: "OCCUPIED",
          activeGuestCount: input.partySize ?? res.partySize,
          occupiedSince: now,
          ...(input.waiterUserId ? { assignedWaiterId: input.waiterUserId } : {}),
        },
      });
      await publishOutboxEvent(tx, {
        tenantId: input.tenantId,
        topic: "waiter.alert",
        aggregateType: "FloorTable",
        aggregateId: tableId,
        payload: {
          message: `${res.guestName} (${res.partySize}p) checked in & seated at ${updated.floorTable?.code ?? "table"}`,
          floorTableId: tableId,
        },
      });
      await publishOutboxEvent(tx, {
        tenantId: input.tenantId,
        topic: "table.updated",
        aggregateType: "FloorTable",
        aggregateId: tableId,
        payload: { tableId, status: "OCCUPIED" },
      });
    }
    return updated;
  });
}
