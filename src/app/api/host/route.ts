import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { seatWalkInGuest, updateHostReservation } from "@/lib/services/host";
import { claimWaitlistOffer } from "@/lib/services/reservations";
import { markTableCleaned } from "@/lib/services/waiter";

const hostAllowedRoles = ["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"] as const;

const hostPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SEAT_WALKIN"),
    guestName: z.string().min(1),
    guestPhone: z.string().min(4),
    partySize: z.number().int().min(1).max(20),
    floorTableId: z.string().optional(),
    waiterUserId: z.string().optional(),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal("RESERVATION_ACTION"),
    reservationId: z.string(),
    resAction: z.enum(["CHECK_IN_SEAT", "UPDATE_DETAILS", "CANCEL", "NO_SHOW"]),
    floorTableId: z.string().optional(),
    partySize: z.number().int().min(1).max(20).optional(),
    reservationAt: z.string().optional(),
    waiterUserId: z.string().optional(),
  }),
  z.object({
    action: z.literal("SEAT_WAITLIST"),
    waitlistEntryId: z.string(),
  }),
  z.object({
    action: z.literal("RELEASE_TABLE"),
    floorTableId: z.string(),
  }),
]);

export async function GET() {
  const auth = await requireApiAuth([...hostAllowedRoles]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [tenant, settings, tables, reservations, waitlist, waiters] = await Promise.all([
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
  ]);

  return NextResponse.json({
    ok: true,
    data: { tenant, settings, tables, reservations, waitlist, waiters },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth([...hostAllowedRoles]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = hostPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid host reception request" }, { status: 400 });
  }

  const { tenantId, userId } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "SEAT_WALKIN") {
      const res = await seatWalkInGuest({
        tenantId,
        guestName: data.guestName,
        guestPhone: data.guestPhone,
        partySize: data.partySize,
        floorTableId: data.floorTableId,
        waiterUserId: data.waiterUserId,
        actorUserId: userId,
        notes: data.notes,
      });
      return NextResponse.json({ ok: true, data: res });
    }

    if (data.action === "RESERVATION_ACTION") {
      const res = await updateHostReservation({
        tenantId,
        reservationId: data.reservationId,
        action: data.resAction,
        floorTableId: data.floorTableId,
        partySize: data.partySize,
        reservationAt: data.reservationAt,
        waiterUserId: data.waiterUserId,
      });
      return NextResponse.json({ ok: true, data: res });
    }

    if (data.action === "SEAT_WAITLIST") {
      const res = await claimWaitlistOffer(tenantId, data.waitlistEntryId);
      return NextResponse.json({ ok: true, data: res });
    }

    if (data.action === "RELEASE_TABLE") {
      await markTableCleaned(tenantId, data.floorTableId);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Host operation failed" },
      { status: 400 },
    );
  }
}
