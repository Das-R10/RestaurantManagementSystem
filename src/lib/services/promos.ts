import { prisma } from "@/lib/db";
import { dispatchWhatsAppMessage } from "@/lib/messaging/whatsapp";

export async function detectDemandDipsAndDraftPromo(
  tenantId: string,
  forceDayIndex?: number,
) {
  const [tenant, settings, coverStats, regularsCount, topCombo] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId } }),
    prisma.historicalCoverStat.findMany({ where: { tenantId }, orderBy: { dayIndex: "asc" } }),
    prisma.customer.count({
      where: { tenantId, segment: { in: ["REGULAR", "VIP", "LUNCH_CROWD"] } },
    }),
    prisma.menuItem.findFirst({
      where: { tenantId, isAvailable: true },
      orderBy: { price: "asc" },
    }),
  ]);

  if (!tenant) throw new Error("Tenant not found");
  const threshold = settings?.dipThresholdPct ?? 25;

  // Optionally update a specific day (e.g. Tuesday Lunch dip simulator)
  if (typeof forceDayIndex === "number") {
    const targetStat = coverStats.find(
      (c) => c.dayIndex === forceDayIndex && c.daypart === "LUNCH",
    );
    if (targetStat) {
      const dippedCovers = Math.max(8, Math.round(targetStat.usualCovers * 0.62));
      await prisma.historicalCoverStat.updateMany({
        where: { id: targetStat.id, tenantId },
        data: {
          bookedCovers: Math.max(6, dippedCovers - 6),
          projectedCovers: dippedCovers,
          dipPct: 38,
          isDipFlagged: true,
        },
      });
    }
  }

  const flaggedStats = await prisma.historicalCoverStat.findMany({
    where: { tenantId, dipPct: { gte: threshold } },
    orderBy: { dipPct: "desc" },
  });

  const primaryDip = flaggedStats[0];
  if (!primaryDip) {
    return { dipDetected: false, campaign: null };
  }

  const promoPrice = topCombo
    ? `${tenant.currencySymbol}${Math.round(topCombo.price * 0.85)}`
    : `${tenant.currencySymbol}12`;
  const itemName = topCombo?.name ?? "Chef's Set Lunch";
  const recipientCount = Math.max(regularsCount, 120);

  const existingDraft = await prisma.promoCampaign.findFirst({
    where: { tenantId, status: "DRAFT", daypart: primaryDip.daypart },
  });

  const campaign = existingDraft
    ? await prisma.promoCampaign.update({
        where: { id: existingDraft.id },
        data: {
          dipPctDetected: primaryDip.dipPct,
          recipientCount,
        },
      })
    : await prisma.promoCampaign.create({
        data: {
          tenantId,
          title: `${primaryDip.dayLabel} ${primaryDip.daypart === "LUNCH" ? "Lunch" : "Dinner"} Dip Recovery`,
          offerText: `Set ${primaryDip.daypart.toLowerCase()} today only: ${itemName} + house drink at ${promoPrice}. Before 11 AM!`,
          promoPriceLabel: promoPrice,
          targetSegment: "REGULAR",
          recipientCount,
          status: settings?.autoSendDipPromos ? "SENT" : "DRAFT",
          daypart: primaryDip.daypart,
          dipPctDetected: primaryDip.dipPct,
          scheduledFor: new Date(Date.now() + 60 * 60_000),
          sentAt: settings?.autoSendDipPromos ? new Date() : null,
        },
      });

  if (campaign.status === "DRAFT") {
    const existingAction = await prisma.actionItem.findFirst({
      where: {
        tenantId,
        targetEntityType: "PromoCampaign",
        targetEntityId: campaign.id,
        status: "PENDING",
      },
    });
    if (!existingAction) {
      await prisma.actionItem.create({
        data: {
          tenantId,
          category: "PROMO_APPROVAL",
          title: `Approve ${primaryDip.dayLabel} Dip Promo (${recipientCount} Regulars)`,
          subtitle: `${primaryDip.dipPct}% covers dip detected · Offer: ${itemName} at ${promoPrice}`,
          urgency: "MEDIUM",
          status: "PENDING",
          targetEntityType: "PromoCampaign",
          targetEntityId: campaign.id,
          payloadJson: { dipPct: primaryDip.dipPct, recipientCount },
        },
      });
    }
  }

  return { dipDetected: true, dip: primaryDip, campaign };
}

export async function sendPromoCampaign(
  tenantId: string,
  campaignId: string,
  userId?: string,
) {
  const [tenant, campaign] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.promoCampaign.findFirst({ where: { id: campaignId, tenantId } }),
  ]);
  if (!tenant || !campaign) throw new Error("Promo campaign not found for tenant.");

  await prisma.promoCampaign.updateMany({
    where: { id: campaign.id, tenantId },
    data: {
      status: "SENT",
      sentAt: new Date(),
    },
  });

  await prisma.actionItem.updateMany({
    where: {
      tenantId,
      targetEntityType: "PromoCampaign",
      targetEntityId: campaign.id,
      status: "PENDING",
    },
    data: {
      status: "RESOLVED",
      resolvedAt: new Date(),
      resolvedByUserId: userId,
    },
  });

  const sampleRegular = await prisma.customer.findFirst({
    where: { tenantId, segment: { in: ["REGULAR", "VIP"] } },
  });
  if (sampleRegular) {
    await dispatchWhatsAppMessage({
      tenantId,
      customerPhone: sampleRegular.phone,
      customerName: sampleRegular.name,
      senderType: "AI_AGENT",
      toolUsed: "broadcast_dip_promo",
      body: `[${tenant.name}] ${campaign.offerText}`,
    });
  }

  return prisma.promoCampaign.findFirst({ where: { id: campaign.id, tenantId } });
}
