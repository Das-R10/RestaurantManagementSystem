import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { detectDemandDipsAndDraftPromo, sendPromoCampaign } from "@/lib/services/promos";

const promoSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("DETECT_DIPS"), forceDayIndex: z.number().int().min(0).max(6).optional() }),
  z.object({ action: z.literal("SEND_CAMPAIGN"), campaignId: z.string() }),
  z.object({
    action: z.literal("CREATE_CAMPAIGN"),
    title: z.string().min(2),
    offerText: z.string().min(5),
    promoPriceLabel: z.string().min(1),
    targetSegment: z.string().default("REGULAR"),
    daypart: z.enum(["LUNCH", "DINNER"]).default("LUNCH"),
  }),
]);

import { EXECUTIVE_ROLES, hasFeaturePermission } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [coverStats, customers, campaigns, tenant] = await Promise.all([
    prisma.historicalCoverStat.findMany({ where: { tenantId }, orderBy: [{ dayIndex: "asc" }, { daypart: "asc" }] }),
    prisma.customer.findMany({ where: { tenantId }, orderBy: { totalSpend: "desc" } }),
    prisma.promoCampaign.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } }),
    prisma.tenant.findUnique({ where: { id: tenantId }, include: { settings: true } }),
  ]);

  return NextResponse.json({ ok: true, data: { coverStats, customers, campaigns, tenant } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = promoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid promo payload" }, { status: 400 });
  }

  const { tenantId, userId, role, managerPermissions } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "DETECT_DIPS") {
      const res = await detectDemandDipsAndDraftPromo(tenantId, data.forceDayIndex);
      return NextResponse.json({ ok: true, data: res });
    }
    if (data.action === "SEND_CAMPAIGN") {
      if (!hasFeaturePermission(role, managerPermissions, "canApprovePromos")) {
        return NextResponse.json({ ok: false, error: "Promo approval permission required" }, { status: 403 });
      }
      const sent = await sendPromoCampaign(tenantId, data.campaignId, userId);
      return NextResponse.json({ ok: true, data: sent });
    }
    if (data.action === "CREATE_CAMPAIGN") {
      const regulars = await prisma.customer.count({ where: { tenantId } });
      const created = await prisma.promoCampaign.create({
        data: {
          tenantId,
          title: data.title,
          offerText: data.offerText,
          promoPriceLabel: data.promoPriceLabel,
          targetSegment: data.targetSegment,
          recipientCount: Math.max(regulars, 80),
          daypart: data.daypart,
          status: "DRAFT",
        },
      });
      return NextResponse.json({ ok: true, data: created });
    }
    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Promo action failed" },
      { status: 400 },
    );
  }
}
