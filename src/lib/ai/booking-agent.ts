import { prisma } from "@/lib/db";
import {
  checkAvailability,
  claimWaitlistOffer,
  createReservation,
} from "@/lib/services/reservations";
import { dispatchWhatsAppMessage, recordInboundWhatsAppMessage } from "@/lib/messaging/whatsapp";
import { formatDateTimeShort } from "@/lib/format";

export interface ParsedBookingIntent {
  intent: "BOOK_TABLE" | "CONFIRM_YES" | "CANCEL_BOOKING" | "INQUIRY";
  partySize: number;
  reservationAt: Date;
}

/**
 * Deterministic natural-language parser for WhatsApp booking & confirmation messages.
 * Never hallucinates table availability or prices — all facts come from tool calls.
 */
export function parseWhatsAppBookingIntent(messageText: string, now = new Date()): ParsedBookingIntent {
  const normalized = messageText.trim().toLowerCase();

  if (/^(yes|confirm|confirmed|on our way|y)\b/.test(normalized)) {
    return { intent: "CONFIRM_YES", partySize: 2, reservationAt: now };
  }
  if (/^(cancel|release|cant make it|can't make it)\b/.test(normalized)) {
    return { intent: "CANCEL_BOOKING", partySize: 2, reservationAt: now };
  }

  // Extract party size: "for 4", "4 pax", "table of 6", "party of 5"
  const paxMatch =
    normalized.match(/(?:for|of|pax|people|guests)\s*(\d{1,2})/) ??
    normalized.match(/(\d{1,2})\s*(?:pax|people|guests)/);
  const partySize = paxMatch?.[1] ? Math.min(20, Math.max(1, Number(paxMatch[1]))) : 2;

  // Determine target day
  const target = new Date(now);
  if (normalized.includes("tomorrow")) {
    target.setDate(target.getDate() + 1);
  }

  // Extract hour/minute: "8pm", "8:30 pm", "20:00", "19:30"
  const timeMatch = normalized.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  let hour = 20; // default 8:00 PM
  let minute = 0;
  if (timeMatch?.[1]) {
    const parsedHour = Number(timeMatch[1]);
    const parsedMinute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const meridiem = timeMatch[3];
    // Avoid mistaking party size digits for hour unless meridiem or colon or "at" is near
    if (meridiem || timeMatch[2] || normalized.includes(`at ${timeMatch[1]}`) || normalized.includes(`${timeMatch[1]}:`)) {
      hour = parsedHour;
      minute = parsedMinute;
      if (meridiem === "pm" && hour < 12) hour += 12;
      if (meridiem === "am" && hour === 12) hour = 0;
    } else {
      // Look specifically for time-like second number after pax
      const explicitTime = normalized.match(/(?:at|@|,)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
      if (explicitTime?.[1]) {
        hour = Number(explicitTime[1]);
        minute = explicitTime[2] ? Number(explicitTime[2]) : 0;
        if (explicitTime[3] === "pm" && hour < 12) hour += 12;
        if (explicitTime[3] === "am" && hour === 12) hour = 0;
      }
    }
  }

  target.setHours(hour, minute, 0, 0);
  if (target.getTime() < now.getTime() - 15 * 60_000 && !normalized.includes("tomorrow")) {
    target.setDate(target.getDate() + 1);
  }

  const looksLikeBooking =
    /table|book|reserve|reservation|pax|tonight|tomorrow|pm|am/.test(normalized);

  return {
    intent: looksLikeBooking ? "BOOK_TABLE" : "INQUIRY",
    partySize,
    reservationAt: target,
  };
}

export async function handleInboundWhatsAppMessage(input: {
  tenantId: string;
  customerPhone: string;
  customerName: string;
  body: string;
}) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: input.tenantId },
    include: { settings: true },
  });
  if (!tenant) throw new Error("Tenant not found");

  const { thread, message } = await recordInboundWhatsAppMessage(input);

  // Respect per-thread AI Autopilot toggle
  if (!thread.autopilotEnabled || tenant.settings?.autopilotEnabled === false) {
    return { thread, inboundMessage: message, autoReplied: false, reason: "Autopilot paused for thread" };
  }

  const parsed = parseWhatsAppBookingIntent(input.body);

  if (parsed.intent === "CONFIRM_YES") {
    // Check if guest has a TABLE_OFFERED waitlist entry first
    const offeredWaitlist = await prisma.waitlistEntry.findFirst({
      where: {
        tenantId: input.tenantId,
        guestPhone: input.customerPhone.trim(),
        status: "TABLE_OFFERED",
      },
    });
    if (offeredWaitlist) {
      const res = await claimWaitlistOffer(input.tenantId, offeredWaitlist.id);
      return { thread, inboundMessage: message, autoReplied: true, action: "WAITLIST_CLAIMED", reservation: res };
    }

    const pendingRes = await prisma.reservation.findFirst({
      where: {
        tenantId: input.tenantId,
        guestPhone: input.customerPhone.trim(),
        status: "WAITING_CONFIRM",
      },
      include: { floorTable: true },
    });

    if (pendingRes) {
      await prisma.reservation.updateMany({
        where: { id: pendingRes.id, tenantId: input.tenantId },
        data: { status: "CONFIRMED", confirmedAt: new Date() },
      });
      const reply = await dispatchWhatsAppMessage({
        tenantId: input.tenantId,
        customerPhone: input.customerPhone,
        customerName: input.customerName,
        senderType: "AI_AGENT",
        toolUsed: "confirm_reservation",
        body: `Thanks ${pendingRes.guestName}! Your Table ${pendingRes.floorTable?.code ?? ""} for ${pendingRes.partySize} pax is confirmed. See you soon! Directions: ${tenant.mapsUrl}`,
      });
      return { thread, inboundMessage: message, autoReplied: true, action: "CONFIRMED", outboundMessage: reply.message };
    }
  }

  if (parsed.intent === "CANCEL_BOOKING") {
    const activeRes = await prisma.reservation.findFirst({
      where: {
        tenantId: input.tenantId,
        guestPhone: input.customerPhone.trim(),
        status: { in: ["CONFIRMED", "WAITING_CONFIRM", "HELD"] },
      },
    });
    if (activeRes) {
      await prisma.reservation.updateMany({
        where: { id: activeRes.id, tenantId: input.tenantId },
        data: { status: "CANCELLED" },
      });
      if (activeRes.floorTableId) {
        await prisma.floorTable.updateMany({
          where: { id: activeRes.floorTableId, tenantId: input.tenantId },
          data: { status: "AVAILABLE" },
        });
      }
      const reply = await dispatchWhatsAppMessage({
        tenantId: input.tenantId,
        customerPhone: input.customerPhone,
        customerName: input.customerName,
        senderType: "AI_AGENT",
        toolUsed: "cancel_reservation",
        body: `Got it, we've cancelled your reservation at ${tenant.name}. Hope to host you another time!`,
      });
      return { thread, inboundMessage: message, autoReplied: true, action: "CANCELLED", outboundMessage: reply.message };
    }
  }

  if (parsed.intent === "BOOK_TABLE") {
    const availability = await checkAvailability(
      input.tenantId,
      parsed.reservationAt,
      parsed.partySize,
    );

    if (availability.available && availability.bestFitTable) {
      const reservation = await createReservation({
        tenantId: input.tenantId,
        guestName: input.customerName,
        guestPhone: input.customerPhone,
        partySize: parsed.partySize,
        reservationAt: parsed.reservationAt,
        floorTableId: availability.bestFitTable.id,
        source: "WHATSAPP_AI",
      });

      const formattedTime = formatDateTimeShort(reservation.reservationAt, tenant.timezone);
      const reply = await dispatchWhatsAppMessage({
        tenantId: input.tenantId,
        customerPhone: input.customerPhone,
        customerName: input.customerName,
        senderType: "AI_AGENT",
        toolUsed: "check_availability -> hold_best_fit_table -> create_reservation",
        body: `Confirmed! Table ${availability.bestFitTable.code} (${availability.bestFitTable.zone.toLowerCase()}) for ${parsed.partySize} pax is booked for ${formattedTime} at ${tenant.name}. Location: ${tenant.mapsUrl}`,
      });

      return {
        thread,
        inboundMessage: message,
        autoReplied: true,
        action: "CREATED_RESERVATION",
        reservation,
        outboundMessage: reply.message,
      };
    }

    // Suggest nearest alternative slot (+60m or -60m) and offer waitlist
    const altSlot = new Date(parsed.reservationAt.getTime() + 60 * 60_000);
    const altCheck = await checkAvailability(input.tenantId, altSlot, parsed.partySize);
    await prisma.waitlistEntry.create({
      data: {
        tenantId: input.tenantId,
        guestName: input.customerName,
        guestPhone: input.customerPhone.trim(),
        partySize: parsed.partySize,
        desiredTime: parsed.reservationAt,
        status: "WAITING",
        notes: "Auto-added by WhatsApp AI when requested slot was full",
      },
    });

    const altText = altCheck.available
      ? `However, Table ${altCheck.bestFitTable?.code} is open at ${formatDateTimeShort(altSlot, tenant.timezone)}. `
      : "";

    const reply = await dispatchWhatsAppMessage({
      tenantId: input.tenantId,
      customerPhone: input.customerPhone,
      customerName: input.customerName,
      senderType: "AI_AGENT",
      toolUsed: "check_availability -> add_to_waitlist",
      body: `We're fully booked for ${parsed.partySize} pax at ${formatDateTimeShort(parsed.reservationAt, tenant.timezone)}. ${altText}I've added you to our priority waitlist and will ping you immediately if a table opens up.`,
    });

    return { thread, inboundMessage: message, autoReplied: true, action: "WAITLISTED", outboundMessage: reply.message };
  }

  const fallback = await dispatchWhatsAppMessage({
    tenantId: input.tenantId,
    customerPhone: input.customerPhone,
    customerName: input.customerName,
    senderType: "AI_AGENT",
    toolUsed: "general_concierge_reply",
    body: `Hi ${input.customerName}! Welcome to ${tenant.name}. Reply with your party size and preferred time (e.g. "Table for 4 tomorrow at 8pm") and I'll lock in a table right away.`,
  });

  return { thread, inboundMessage: message, autoReplied: true, action: "CONCIERGE", outboundMessage: fallback.message };
}
