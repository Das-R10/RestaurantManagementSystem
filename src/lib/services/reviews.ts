import { prisma } from "@/lib/db";
import { dispatchWhatsAppMessage } from "@/lib/messaging/whatsapp";
import type { ReviewRouteStatus, ReviewSentiment } from "@prisma/client";

export function classifyReviewRoute(rating: number): {
  sentiment: ReviewSentiment;
  routeStatus: ReviewRouteStatus;
} {
  if (rating >= 4) {
    return { sentiment: "POSITIVE", routeStatus: "ROUTED_TO_GOOGLE" };
  }
  return { sentiment: "NEGATIVE", routeStatus: "PRIVATE_ESCALATION" };
}

export async function routeIncomingReview(input: {
  tenantId: string;
  guestName: string;
  guestPhone: string;
  rating: number;
  comment: string;
  source?: string;
}) {
  const [tenant, settings] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: input.tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId: input.tenantId } }),
  ]);
  if (!tenant) throw new Error("Tenant not found");

  const { sentiment, routeStatus } = classifyReviewRoute(input.rating);

  const review = await prisma.reviewFeedback.create({
    data: {
      tenantId: input.tenantId,
      guestName: input.guestName,
      guestPhone: input.guestPhone,
      rating: input.rating,
      comment: input.comment,
      sentiment,
      routeStatus,
      source: input.source ?? "WHATSAPP_CHECKIN",
      checkInSentAt: new Date(Date.now() - 30 * 60_000),
      repliedAt: routeStatus === "ROUTED_TO_GOOGLE" ? new Date() : null,
    },
  });

  if (routeStatus === "ROUTED_TO_GOOGLE") {
    await dispatchWhatsAppMessage({
      tenantId: input.tenantId,
      customerPhone: input.guestPhone,
      customerName: input.guestName,
      senderType: "AI_AGENT",
      toolUsed: "route_positive_review_to_google",
      body: `Thank you so much ${input.guestName}! We're thrilled you loved your experience at ${tenant.name}. If you have 10 seconds, a quick Google review helps our team a ton: ${tenant.googleReviewUrl}`,
    });
  } else {
    const publicLinkNote = settings?.keepPublicReviewLinkVisible
      ? ` (You can also view our public listing anytime at ${tenant.googleReviewUrl}.)`
      : "";

    await dispatchWhatsAppMessage({
      tenantId: input.tenantId,
      customerPhone: input.guestPhone,
      customerName: input.guestName,
      senderType: "AI_AGENT",
      toolUsed: "escalate_private_negative_review",
      body: `Thank you for your honest feedback, ${input.guestName}. I've routed your note straight to our owner at ${tenant.name} so we can make this right for you right away.${publicLinkNote}`,
    });

    await prisma.actionItem.create({
      data: {
        tenantId: input.tenantId,
        category: "NEGATIVE_REVIEW",
        title: `Private ${input.rating}★ Feedback · ${input.guestName}`,
        subtitle: `"${input.comment}" — Held privately for direct owner recovery`,
        urgency: "HIGH",
        status: "PENDING",
        targetEntityType: "ReviewFeedback",
        targetEntityId: review.id,
        payloadJson: { rating: input.rating, guestName: input.guestName },
      },
    });
  }

  return review;
}

export async function respondToPrivateReview(input: {
  tenantId: string;
  reviewId: string;
  ownerReply: string;
  voucherCode?: string;
  userId?: string;
}) {
  const [tenant, review] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: input.tenantId } }),
    prisma.reviewFeedback.findFirst({ where: { id: input.reviewId, tenantId: input.tenantId } }),
  ]);

  if (!tenant || !review) throw new Error("Review not found for tenant.");

  await prisma.reviewFeedback.updateMany({
    where: { id: review.id, tenantId: input.tenantId },
    data: {
      routeStatus: "RESOLVED",
      ownerReply: input.ownerReply,
      voucherCode: input.voucherCode || null,
      repliedAt: new Date(),
    },
  });

  await prisma.actionItem.updateMany({
    where: {
      tenantId: input.tenantId,
      targetEntityType: "ReviewFeedback",
      targetEntityId: review.id,
      status: "PENDING",
    },
    data: {
      status: "RESOLVED",
      resolvedAt: new Date(),
      resolvedByUserId: input.userId,
    },
  });

  const voucherText = input.voucherCode
    ? ` As a personal apology, please enjoy code ${input.voucherCode} on your next visit.`
    : "";

  await dispatchWhatsAppMessage({
    tenantId: input.tenantId,
    customerPhone: review.guestPhone,
    customerName: review.guestName,
    senderType: "STAFF",
    toolUsed: "owner_review_recovery",
    body: `Hi ${review.guestName}, this is the owner at ${tenant.name}. ${input.ownerReply}${voucherText}`,
  });

  return prisma.reviewFeedback.findFirst({ where: { id: review.id, tenantId: input.tenantId } });
}

export async function sendNextMorningCheckIns(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new Error("Tenant not found");

  const yesterdayStart = new Date();
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);
  yesterdayStart.setHours(0, 0, 0, 0);

  const recentReservations = await prisma.reservation.findMany({
    where: {
      tenantId,
      status: { in: ["CONFIRMED", "SEATED", "COMPLETED"] },
      reservationAt: { gte: yesterdayStart },
    },
    take: 5,
  });

  let sentCount = 0;
  for (const res of recentReservations) {
    // Idempotency guard: avoid sending duplicate check-ins if cron retries
    const alreadySent = await prisma.conversationMessage.findFirst({
      where: {
        toolUsed: "next_morning_review_checkin",
        createdAt: { gte: yesterdayStart },
        thread: {
          tenantId,
          customerPhone: res.guestPhone.trim(),
        },
      },
      select: { id: true },
    });
    if (alreadySent) continue;

    await dispatchWhatsAppMessage({
      tenantId,
      customerPhone: res.guestPhone,
      customerName: res.guestName,
      senderType: "SYSTEM",
      toolUsed: "next_morning_review_checkin",
      body: `Morning ${res.guestName}! How was your visit at ${tenant.name}? Reply with 1–5 stars and a quick note.`,
    });
    sentCount += 1;
  }

  return { sentCount };
}
