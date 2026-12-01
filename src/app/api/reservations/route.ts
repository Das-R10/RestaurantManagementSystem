import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { createReservation } from "@/lib/services/reservations";
import { dispatchWhatsAppMessage } from "@/lib/messaging/whatsapp";
import { handleInboundWhatsAppMessage } from "@/lib/ai/booking-agent";

const reservationPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("CREATE_RESERVATION"),
    guestName: z.string().min(1),
    guestPhone: z.string().min(4),
    partySize: z.number().int().min(1).max(20),
    reservationAt: z.string(),
    floorTableId: z.string().optional(),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal("UPDATE_TABLE_STATUS"),
    tableId: z.string(),
    status: z.enum(["AVAILABLE", "HELD", "CONFIRMED", "SEATED", "RELEASED"]),
  }),
  z.object({
    action: z.literal("UPDATE_RESERVATION_STATUS"),
    reservationId: z.string(),
    status: z.enum(["CONFIRMED", "SEATED", "NO_REPLY", "CANCELLED", "COMPLETED"]),
  }),
  z.object({
    action: z.literal("TOGGLE_THREAD_AUTOPILOT"),
    threadId: z.string(),
    autopilotEnabled: z.boolean(),
  }),
  z.object({
    action: z.literal("SEND_STAFF_REPLY"),
    threadId: z.string(),
    body: z.string().min(1),
  }),
  z.object({
    action: z.literal("SIMULATE_GUEST_MESSAGE"),
    customerName: z.string().min(1),
    customerPhone: z.string().min(4),
    body: z.string().min(1),
  }),
]);

export async function GET() {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [tables, reservations, threads] = await Promise.all([
    prisma.floorTable.findMany({ where: { tenantId, isActive: true }, orderBy: { code: "asc" } }),
    prisma.reservation.findMany({
      where: { tenantId },
      include: { floorTable: true },
      orderBy: { reservationAt: "asc" },
    }),
    prisma.conversationThread.findMany({
      where: { tenantId },
      include: {
        messages: { orderBy: { createdAt: "asc" } },
      },
      orderBy: { lastMessageAt: "desc" },
    }),
  ]);

  return NextResponse.json({ ok: true, data: { tables, reservations, threads } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = reservationPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid reservation request" }, { status: 400 });
  }

  const { tenantId } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "CREATE_RESERVATION") {
      const res = await createReservation({
        tenantId,
        guestName: data.guestName,
        guestPhone: data.guestPhone,
        partySize: data.partySize,
        reservationAt: new Date(data.reservationAt),
        floorTableId: data.floorTableId,
        source: "MANUAL",
        notes: data.notes,
      });
      return NextResponse.json({ ok: true, data: res });
    }

    if (data.action === "UPDATE_TABLE_STATUS") {
      await prisma.floorTable.updateMany({
        where: { id: data.tableId, tenantId },
        data: { status: data.status },
      });
      return NextResponse.json({ ok: true });
    }

    if (data.action === "UPDATE_RESERVATION_STATUS") {
      const res = await prisma.reservation.findFirst({
        where: { id: data.reservationId, tenantId },
      });
      if (!res) return NextResponse.json({ ok: false, error: "Reservation not found" }, { status: 404 });

      await prisma.reservation.updateMany({
        where: { id: res.id, tenantId },
        data: {
          status: data.status,
          ...(data.status === "CONFIRMED" ? { confirmedAt: new Date() } : {}),
        },
      });
      if (res.floorTableId) {
        const nextTableStatus =
          data.status === "SEATED"
            ? "SEATED"
            : data.status === "CONFIRMED"
              ? "CONFIRMED"
              : "AVAILABLE";
        await prisma.floorTable.updateMany({
          where: { id: res.floorTableId, tenantId },
          data: { status: nextTableStatus },
        });
      }
      return NextResponse.json({ ok: true });
    }

    if (data.action === "TOGGLE_THREAD_AUTOPILOT") {
      await prisma.conversationThread.updateMany({
        where: { id: data.threadId, tenantId },
        data: { autopilotEnabled: data.autopilotEnabled },
      });
      return NextResponse.json({ ok: true });
    }

    if (data.action === "SEND_STAFF_REPLY") {
      const thread = await prisma.conversationThread.findFirst({
        where: { id: data.threadId, tenantId },
      });
      if (!thread) return NextResponse.json({ ok: false, error: "Thread not found" }, { status: 404 });
      const sent = await dispatchWhatsAppMessage({
        tenantId,
        customerPhone: thread.customerPhone,
        customerName: thread.customerName,
        senderType: "STAFF",
        body: data.body,
      });
      return NextResponse.json({ ok: true, data: sent });
    }

    if (data.action === "SIMULATE_GUEST_MESSAGE") {
      const handled = await handleInboundWhatsAppMessage({
        tenantId,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        body: data.body,
      });
      return NextResponse.json({ ok: true, data: handled });
    }

    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Operation failed" },
      { status: 400 },
    );
  }
}
