import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import {
  bumpOrReopenKitchenTicket,
  getKdsWorkspaceData,
  updateKitchenTicketItemStatus,
} from "@/lib/services/kds";
import { buildEscPosKotText, dispatchToEscPosBridge } from "@/lib/printing/printer";

const kdsPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SET_ITEM_STATUS"),
    ticketItemId: z.string(),
    status: z.enum(["PENDING", "PREPARING", "READY", "SERVED"]),
  }),
  z.object({
    action: z.literal("TICKET_ACTION"),
    kitchenTicketId: z.string(),
    ticketAction: z.enum(["START", "BUMP", "REOPEN", "FLAG_DELAY"]),
    reason: z.string().optional(),
  }),
  z.object({
    action: z.literal("PRINT_KOT"),
    kitchenTicketId: z.string(),
    forceReprint: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("ASSIGN_MENU_STATION"),
    menuItemId: z.string(),
    stationIds: z.array(z.string()).min(1),
  }),
]);

export async function GET() {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "KITCHEN_STAFF"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const data = await getKdsWorkspaceData(auth.ctx.tenantId);
  return NextResponse.json({ ok: true, data });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "KITCHEN_STAFF"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = kdsPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid KDS request" }, { status: 400 });
  }

  const { tenantId, userId, role, employeeProfile } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "SET_ITEM_STATUS") {
      const updated = await updateKitchenTicketItemStatus({
        tenantId,
        ticketItemId: data.ticketItemId,
        nextStatus: data.status,
        actorUserId: userId,
      });
      return NextResponse.json({ ok: true, data: updated });
    }

    if (data.action === "TICKET_ACTION") {
      if (data.ticketAction === "REOPEN") {
        const canReopen =
          role === "OWNER" ||
          role === "SUPER_ADMIN" ||
          role === "MANAGER" ||
          Boolean(employeeProfile?.canReopenKds);
        if (!canReopen) {
          return NextResponse.json(
            { ok: false, error: "Reopen ticket permission required" },
            { status: 403 },
          );
        }
      }
      const updated = await bumpOrReopenKitchenTicket({
        tenantId,
        kitchenTicketId: data.kitchenTicketId,
        action: data.ticketAction,
        actorUserId: userId,
        reason: data.reason,
      });
      return NextResponse.json({ ok: true, data: updated });
    }

    if (data.action === "PRINT_KOT") {
      const [ticket, tenant, settings] = await Promise.all([
        prisma.kitchenTicket.findFirst({
          where: { id: data.kitchenTicketId, tenantId },
          include: { kitchenStation: true, items: true, order: true },
        }),
        prisma.tenant.findUnique({ where: { id: tenantId } }),
        prisma.tenantSettings.findUnique({ where: { tenantId } }),
      ]);
      if (!ticket || !tenant) {
        return NextResponse.json({ ok: false, error: "Kitchen ticket not found" }, { status: 404 });
      }
      if (ticket.printCount > 0 && !data.forceReprint) {
        return NextResponse.json(
          {
            ok: false,
            code: "DUPLICATE_PRINT_PREVENTED",
            error: `Ticket ${ticket.ticketNumber} already printed ${ticket.printCount}×. Confirm reprint to print again.`,
          },
          { status: 409 },
        );
      }

      const kotText = buildEscPosKotText({
        venueName: tenant.name,
        ticketNumber: ticket.ticketNumber,
        orderNumber: ticket.order.orderNumber,
        stationName: ticket.kitchenStation.name,
        printerName: ticket.kitchenStation.printerName,
        channel: ticket.order.channel,
        fulfillmentType: ticket.order.fulfillmentType,
        tableCode: ticket.order.tableCodeSnapshot,
        priority: ticket.priority,
        createdAt: ticket.createdAt.toISOString(),
        items: ticket.items.map((i) => ({
          itemName: i.itemName,
          quantity: i.quantity,
          modifiers: i.modifiers,
          notes: i.notes,
        })),
      });

      const printResult = await dispatchToEscPosBridge(settings?.escposBridgeUrl, {
        type: "KOT",
        printerName: ticket.kitchenStation.printerName,
        text: kotText,
      });

      await prisma.kitchenTicket.update({
        where: { id: ticket.id },
        data: { printCount: { increment: 1 }, lastPrintedAt: new Date() },
      });

      return NextResponse.json({
        ok: true,
        data: { kotText, printResult, printCount: ticket.printCount + 1 },
      });
    }

    if (data.action === "ASSIGN_MENU_STATION") {
      if (role !== "OWNER" && role !== "SUPER_ADMIN" && role !== "MANAGER") {
        return NextResponse.json({ ok: false, error: "Only owners/managers can map stations" }, { status: 403 });
      }
      const [menu, stations] = await Promise.all([
        prisma.menuItem.findFirst({ where: { id: data.menuItemId, tenantId } }),
        prisma.kitchenStation.findMany({ where: { tenantId, id: { in: data.stationIds } } }),
      ]);
      if (!menu || stations.length === 0) {
        return NextResponse.json({ ok: false, error: "Menu item or station not found" }, { status: 404 });
      }
      await prisma.$transaction([
        prisma.menuItemStation.deleteMany({ where: { tenantId, menuItemId: menu.id } }),
        prisma.menuItemStation.createMany({
          data: stations.map((s) => ({
            tenantId,
            menuItemId: menu.id,
            kitchenStationId: s.id,
          })),
        }),
      ]);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "Unsupported KDS action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "KDS operation failed" },
      { status: 400 },
    );
  }
}
