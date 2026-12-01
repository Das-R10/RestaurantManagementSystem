import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import {
  respondToPrivateReview,
  routeIncomingReview,
  sendNextMorningCheckIns,
} from "@/lib/services/reviews";

const reviewSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("SEND_MORNING_CHECKINS") }),
  z.object({
    action: z.literal("SUBMIT_REVIEW"),
    guestName: z.string().min(1),
    guestPhone: z.string().min(4),
    rating: z.number().int().min(1).max(5),
    comment: z.string().min(1),
  }),
  z.object({
    action: z.literal("REPLY_PRIVATE"),
    reviewId: z.string(),
    ownerReply: z.string().min(2),
    voucherCode: z.string().optional(),
  }),
]);

import { EXECUTIVE_ROLES } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [reviews, tenant, settings] = await Promise.all([
    prisma.reviewFeedback.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } }),
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId } }),
  ]);

  return NextResponse.json({ ok: true, data: { reviews, tenant, settings } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid review request" }, { status: 400 });
  }

  const { tenantId, userId } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "SEND_MORNING_CHECKINS") {
      const res = await sendNextMorningCheckIns(tenantId);
      return NextResponse.json({ ok: true, data: res });
    }
    if (data.action === "SUBMIT_REVIEW") {
      const review = await routeIncomingReview({
        tenantId,
        guestName: data.guestName,
        guestPhone: data.guestPhone,
        rating: data.rating,
        comment: data.comment,
      });
      return NextResponse.json({ ok: true, data: review });
    }
    if (data.action === "REPLY_PRIVATE") {
      const updated = await respondToPrivateReview({
        tenantId,
        reviewId: data.reviewId,
        ownerReply: data.ownerReply,
        voucherCode: data.voucherCode,
        userId,
      });
      return NextResponse.json({ ok: true, data: updated });
    }
    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Review action failed" },
      { status: 400 },
    );
  }
}
