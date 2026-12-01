import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { approveAndSendPurchaseOrder } from "@/lib/services/inventory";
import { respondToPrivateReview } from "@/lib/services/reviews";
import { sendPromoCampaign } from "@/lib/services/promos";
import { generateMorningBrief } from "@/lib/services/morning-brief";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("REFRESH_BRIEF") }),
  z.object({ action: z.literal("APPROVE_PO"), actionItemId: z.string(), purchaseOrderId: z.string() }),
  z.object({
    action: z.literal("REPLY_REVIEW"),
    actionItemId: z.string(),
    reviewId: z.string(),
    ownerReply: z.string().min(3),
    voucherCode: z.string().optional(),
  }),
  z.object({ action: z.literal("APPROVE_PROMO"), actionItemId: z.string(), campaignId: z.string() }),
  z.object({ action: z.literal("DISMISS"), actionItemId: z.string() }),
]);

import { EXECUTIVE_ROLES, hasFeaturePermission } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(EXECUTIVE_ROLES, "canViewRevenue");
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [tenant, snapshot, actionItems, jobLogs] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, include: { settings: true } }),
    prisma.dailyBriefSnapshot.findFirst({
      where: { tenantId },
      orderBy: { generatedAt: "desc" },
    }),
    prisma.actionItem.findMany({
      where: { tenantId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    }),
    prisma.jobRunLog.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
  ]);

  return NextResponse.json({
    ok: true,
    data: { tenant, snapshot, actionItems, jobLogs },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid action payload" }, { status: 400 });
  }

  const { tenantId, userId, role, managerPermissions } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "REFRESH_BRIEF") {
      const snapshot = await generateMorningBrief(tenantId);
      return NextResponse.json({ ok: true, data: snapshot });
    }
    if (data.action === "APPROVE_PO") {
      if (!hasFeaturePermission(role, managerPermissions, "canApprovePO")) {
        return NextResponse.json({ ok: false, error: "Manager PO approval permission required" }, { status: 403 });
      }
      const po = await approveAndSendPurchaseOrder(tenantId, data.purchaseOrderId, userId);
      return NextResponse.json({ ok: true, data: po });
    }
    if (data.action === "REPLY_REVIEW") {
      const review = await respondToPrivateReview({
        tenantId,
        reviewId: data.reviewId,
        ownerReply: data.ownerReply,
        voucherCode: data.voucherCode,
        userId,
      });
      return NextResponse.json({ ok: true, data: review });
    }
    if (data.action === "APPROVE_PROMO") {
      if (!hasFeaturePermission(role, managerPermissions, "canApprovePromos")) {
        return NextResponse.json({ ok: false, error: "Manager promo approval permission required" }, { status: 403 });
      }
      const campaign = await sendPromoCampaign(tenantId, data.campaignId, userId);
      return NextResponse.json({ ok: true, data: campaign });
    }
    if (data.action === "DISMISS") {
      await prisma.actionItem.updateMany({
        where: { id: data.actionItemId, tenantId },
        data: { status: "DISMISSED", resolvedAt: new Date(), resolvedByUserId: userId },
      });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: false, error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Action failed" },
      { status: 400 },
    );
  }
}
