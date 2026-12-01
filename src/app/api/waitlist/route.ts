import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import {
  claimWaitlistOffer,
  processNoShowTimeoutAndBackfill,
  sendPreBookingPings,
} from "@/lib/services/reservations";

const waitlistSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("SEND_2H_PINGS") }),
  z.object({
    action: z.literal("TRIGGER_NO_SHOW"),
    reservationId: z.string().optional(),
  }),
  z.object({
    action: z.literal("CLAIM_WAITLIST"),
    waitlistEntryId: z.string(),
  }),
  z.object({
    action: z.literal("ADD_WAITLIST"),
    guestName: z.string().min(1),
    guestPhone: z.string().min(4),
    partySize: z.number().int().min(1).max(20),
    desiredTime: z.string(),
    notes: z.string().optional(),
  }),
]);

export async function GET() {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [reservations, waitlist, settings] = await Promise.all([
    prisma.reservation.findMany({
      where: { tenantId },
      include: { floorTable: true },
      orderBy: { reservationAt: "asc" },
    }),
    prisma.waitlistEntry.findMany({
      where: { tenantId },
      include: { offeredTable: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.tenantSettings.findUnique({ where: { tenantId } }),
  ]);

  return NextResponse.json({ ok: true, data: { reservations, waitlist, settings } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = waitlistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid waitlist payload" }, { status: 400 });
  }

  const { tenantId } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "SEND_2H_PINGS") {
      const res = await sendPreBookingPings(tenantId);
      return NextResponse.json({ ok: true, data: res });
    }
    if (data.action === "TRIGGER_NO_SHOW") {
      const res = await processNoShowTimeoutAndBackfill(tenantId, data.reservationId);
      return NextResponse.json({ ok: true, data: res });
    }
    if (data.action === "CLAIM_WAITLIST") {
      const res = await claimWaitlistOffer(tenantId, data.waitlistEntryId);
      return NextResponse.json({ ok: true, data: res });
    }
    if (data.action === "ADD_WAITLIST") {
      const created = await prisma.waitlistEntry.create({
        data: {
          tenantId,
          guestName: data.guestName,
          guestPhone: data.guestPhone,
          partySize: data.partySize,
          desiredTime: new Date(data.desiredTime),
          notes: data.notes,
        },
      });
      return NextResponse.json({ ok: true, data: created });
    }
    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Waitlist action failed" },
      { status: 400 },
    );
  }
}
