import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { handleInboundWhatsAppMessage } from "@/lib/ai/booking-agent";
import { ingestExternalOrder } from "@/lib/services/orders";
import { deductBomForOrder, syncLowStockPurchaseOrders } from "@/lib/services/inventory";
import { processNoShowTimeoutAndBackfill } from "@/lib/services/reservations";
import { routeIncomingReview } from "@/lib/services/reviews";
import { detectDemandDipsAndDraftPromo } from "@/lib/services/promos";
import { acceptShiftCover, reportSickCallAndFindCover } from "@/lib/services/roster";
import { generateMorningBrief } from "@/lib/services/morning-brief";
import { seatWalkInGuest } from "@/lib/services/host";
import { ensureQrCodesForTenant } from "@/lib/services/qr";
import { generateInvoiceForOrder, settleInvoicePayment } from "@/lib/services/billing";
import type { OrderChannel } from "@prisma/client";

const simulatorSchema = z.object({
  event: z.enum([
    "MIDNIGHT_BOOKING",
    "INCOMING_ORDER",
    "NOSHOW_TIMEOUT",
    "NEXT_MORNING_REVIEWS",
    "QUIET_TUESDAY_DIP",
    "LOW_STOCK_TRIGGER",
    "STAFF_SICK_CALL",
    "GENERATE_MORNING_BRIEF",
    "WAITER_POS_ORDER",
    "HOST_WALKIN_SEAT",
    "QR_TABLE_ORDER",
    "POS_BILL_SETTLED",
  ]),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = simulatorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid simulator event" }, { status: 400 });
  }

  const { tenantId } = auth.ctx;
  const event = parsed.data.event;

  try {
    switch (event) {
      case "MIDNIGHT_BOOKING": {
        const suffix = Math.floor(100 + Math.random() * 899);
        const res = await handleInboundWhatsAppMessage({
          tenantId,
          customerName: `Maya Lin #${suffix}`,
          customerPhone: `+65 9811 ${suffix}`,
          body: "Hi! Table for 4 tomorrow, 8pm?",
        });
        return NextResponse.json({
          ok: true,
          message: `WhatsApp AI processed midnight booking (${res.action}).`,
          data: res,
        });
      }

      case "INCOMING_ORDER": {
        const [tenant, menuItems] = await Promise.all([
          prisma.tenant.findUnique({ where: { id: tenantId }, include: { settings: true } }),
          prisma.menuItem.findMany({ where: { tenantId, isAvailable: true }, take: 2 }),
        ]);
        const channels = (tenant?.settings?.enabledChannels ?? ["DIRECT_WEB"]) as OrderChannel[];
        const channel = channels[Math.floor(Math.random() * channels.length)] ?? "DIRECT_WEB";
        const firstItem = menuItems[0];
        const order = await ingestExternalOrder({
          tenantId,
          channel,
          customerName: "Zara Lim",
          customerPhone: "+65 9444 2211",
          deliveryAddress: "88 Emerald Hill Rd",
          fulfillmentType: channel === "DIRECT_WEB" ? "PICKUP" : "DELIVERY",
          items: [
            {
              menuItemId: firstItem?.id,
              itemName: firstItem?.name ?? "Chef Special",
              quantity: 2,
              unitPrice: firstItem?.price ?? 18,
              modifiers: "Extra spice",
            },
          ],
        });
        await deductBomForOrder(tenantId, order.id);
        return NextResponse.json({
          ok: true,
          message: `Injected ${channel} Order ${order.orderNumber}, dispatched KOT to KDS & deducted BOM stock.`,
          data: order,
        });
      }

      case "NOSHOW_TIMEOUT": {
        let waiting = await prisma.reservation.findFirst({
          where: { tenantId, status: "WAITING_CONFIRM" },
        });
        if (!waiting) {
          const table = await prisma.floorTable.findFirst({
            where: { tenantId, isActive: true, capacity: { gte: 4 } },
          });
          if (table) {
            waiting = await prisma.reservation.create({
              data: {
                tenantId,
                floorTableId: table.id,
                guestName: "No-Reply Guest",
                guestPhone: "+65 9000 0001",
                partySize: table.capacity,
                reservationAt: new Date(Date.now() + 90 * 60_000),
                status: "WAITING_CONFIRM",
                pingSentAt: new Date(Date.now() - 60 * 60_000),
              },
            });
          }
        }
        const res = await processNoShowTimeoutAndBackfill(tenantId, waiting?.id);
        return NextResponse.json({
          ok: true,
          message: `Processed no-show timeout (${res.processedCount} released) and triggered waitlist backfill offer.`,
          data: res,
        });
      }

      case "NEXT_MORNING_REVIEWS": {
        const [pos, neg] = await Promise.all([
          routeIncomingReview({
            tenantId,
            guestName: "Claire Tan",
            guestPhone: "+65 9555 0101",
            rating: 5,
            comment: "Incredible hospitality and spotless timing!",
          }),
          routeIncomingReview({
            tenantId,
            guestName: "Dev Kapoor",
            guestPhone: "+65 9555 0202",
            rating: 3,
            comment: "Mains took 35 minutes during the dinner rush.",
          }),
        ]);
        return NextResponse.json({
          ok: true,
          message: "Simulated 5★ Google-routed review + 3★ private owner escalation.",
          data: { pos, neg },
        });
      }

      case "QUIET_TUESDAY_DIP": {
        const res = await detectDemandDipsAndDraftPromo(tenantId, 1);
        return NextResponse.json({
          ok: true,
          message: "Flagged 38% Tuesday Lunch dip and prepared Regulars promo broadcast.",
          data: res,
        });
      }

      case "LOW_STOCK_TRIGGER": {
        const ing = await prisma.ingredient.findFirst({
          where: { tenantId, supplierId: { not: null } },
          orderBy: { currentStock: "desc" },
        });
        if (!ing) throw new Error("No supplier-linked ingredient found.");
        const criticalStock = Number((ing.parLevel * 0.14).toFixed(2));
        await prisma.ingredient.updateMany({
          where: { id: ing.id, tenantId },
          data: { currentStock: criticalStock },
        });
        const poResult = await syncLowStockPurchaseOrders(tenantId);
        return NextResponse.json({
          ok: true,
          message: `Dropped ${ing.name} to 14% (${criticalStock} ${ing.unit}) and drafted Supplier PO.`,
          data: poResult,
        });
      }

      case "STAFF_SICK_CALL": {
        const shift = await prisma.shift.findFirst({
          where: { tenantId, status: "SCHEDULED" },
          orderBy: { dayIndex: "desc" },
        });
        if (!shift) throw new Error("No scheduled shift available to simulate sick call.");
        const res = await reportSickCallAndFindCover(tenantId, shift.id, "Reported sick via Simulator");
        if (res.coverRequestId) {
          await acceptShiftCover(tenantId, res.coverRequestId);
        }
        return NextResponse.json({
          ok: true,
          message: res.coverOfferedTo
            ? `Simulated sick call on shift — ${res.coverOfferedTo} accepted standby cover!`
            : "Simulated sick call — escalated uncovered shift to Morning Brief.",
          data: res,
        });
      }

      case "GENERATE_MORNING_BRIEF": {
        const snapshot = await generateMorningBrief(tenantId);
        return NextResponse.json({
          ok: true,
          message: "Refreshed 7:00 AM Morning Brief KPIs and Needs You queue.",
          data: snapshot,
        });
      }

      case "WAITER_POS_ORDER": {
        const [table, menuItems] = await Promise.all([
          prisma.floorTable.findFirst({ where: { tenantId, isActive: true }, orderBy: { code: "asc" } }),
          prisma.menuItem.findMany({ where: { tenantId, isAvailable: true }, take: 3 }),
        ]);
        if (!table || menuItems.length === 0) throw new Error("Missing floor table or menu items.");
        const order = await ingestExternalOrder({
          tenantId,
          channel: "WAITER_POS",
          floorTableId: table.id,
          waiterUserId: auth.ctx.userId,
          waiterName: auth.ctx.session.name,
          guestCount: Math.min(4, table.capacity),
          customerName: `Table ${table.code}`,
          customerPhone: "DINE_IN",
          fulfillmentType: "DINE_IN",
          notes: "Less spicy · Extra gravy",
          items: menuItems.slice(0, 2).map((m) => ({
            menuItemId: m.id,
            itemName: m.name,
            quantity: 2,
            unitPrice: m.price,
          })),
        });
        return NextResponse.json({
          ok: true,
          message: `Waiter fired ${order.orderNumber} for Table ${table.code} -> split across Kitchen Stations.`,
          data: order,
        });
      }

      case "HOST_WALKIN_SEAT": {
        const suffix = Math.floor(10 + Math.random() * 89);
        const res = await seatWalkInGuest({
          tenantId,
          guestName: `Walk-In Party #${suffix}`,
          guestPhone: `+91 98220 00${suffix}`,
          partySize: 4,
          actorUserId: auth.ctx.userId,
        });
        return NextResponse.json({
          ok: true,
          message: res.waitlisted
            ? "Floor full — Host added walk-in guest to priority Waitlist."
            : `Host seated Walk-In #${suffix} at Table ${res.table?.code ?? ""} & synced Waiter floor.`,
          data: res,
        });
      }

      case "QR_TABLE_ORDER": {
        const [tenant, menuItems] = await Promise.all([
          prisma.tenant.findUnique({ where: { id: tenantId }, include: { settings: true } }),
          prisma.menuItem.findMany({ where: { tenantId, isAvailable: true }, take: 1 }),
        ]);
        const qrs = await ensureQrCodesForTenant(tenantId);
        const qr = qrs[0];
        const firstMenu = menuItems[0];
        if (!qr || !firstMenu) throw new Error("No table QR or menu item found.");
        const order = await ingestExternalOrder({
          tenantId,
          channel: "QR_DINE_IN",
          floorTableId: qr.floorTableId,
          requiresStaffApproval: Boolean(tenant?.settings?.requireQrOrderApproval),
          customerName: `QR Guest (${qr.floorTable.code})`,
          customerPhone: "+91 98111 44000",
          fulfillmentType: "DINE_IN",
          items: [
            {
              menuItemId: firstMenu.id,
              itemName: firstMenu.name,
              quantity: 1,
              unitPrice: firstMenu.price,
            },
          ],
        });
        return NextResponse.json({
          ok: true,
          message: `Simulated verified QR scan on Table ${qr.floorTable.code} -> Order ${order.orderNumber} (${order.status}).`,
          data: order,
        });
      }

      case "POS_BILL_SETTLED": {
        const openOrder = await prisma.order.findFirst({
          where: {
            tenantId,
            status: { notIn: ["CANCELLED", "COMPLETED", "PENDING_APPROVAL"] },
            invoices: { none: { status: "PAID" } },
          },
          orderBy: { createdAt: "desc" },
        });
        if (!openOrder) throw new Error("No open unbilled order available — trigger an order first.");
        const invoice = await generateInvoiceForOrder({
          tenantId,
          orderId: openOrder.id,
          issuedByUserId: auth.ctx.userId,
        });
        const settled = await settleInvoicePayment({
          tenantId,
          invoiceId: invoice.id,
          method: "UPI",
          amount: invoice.totalAmount,
          processedByUserId: auth.ctx.userId,
        });
        return NextResponse.json({
          ok: true,
          message: `Settled ${settled.invoice.invoiceNumber} via UPI & marked Table CLEANING.`,
          data: settled,
        });
      }
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Simulation failed" },
      { status: 400 },
    );
  }
}
