import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { PromosClient } from "@/components/boh/promos-client";

import { EXECUTIVE_ROLES } from "@/lib/rbac";

async function PromosContent() {
  const ctx = await requirePageAuth(EXECUTIVE_ROLES);
  const [tenant, settings, coverStats, customers, campaigns] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId } }),
    prisma.historicalCoverStat.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: [{ dayIndex: "asc" }, { daypart: "asc" }],
    }),
    prisma.customer.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { totalSpend: "desc" },
    }),
    prisma.promoCampaign.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  if (!tenant) return null;

  return (
    <PromosClient
      currencySymbol={tenant.currencySymbol}
      timezone={tenant.timezone}
      dipThresholdPct={settings?.dipThresholdPct ?? 25}
      coverStats={coverStats}
      customers={customers.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        segment: c.segment,
        visitCount: c.visitCount,
        orderCount: c.orderCount,
        totalSpend: c.totalSpend,
        favoriteItem: c.favoriteItem,
      }))}
      campaigns={campaigns.map((cp) => ({
        id: cp.id,
        title: cp.title,
        offerText: cp.offerText,
        promoPriceLabel: cp.promoPriceLabel,
        targetSegment: cp.targetSegment,
        recipientCount: cp.recipientCount,
        status: cp.status,
        daypart: cp.daypart,
        dipPctDetected: cp.dipPctDetected,
        sentAt: cp.sentAt?.toISOString() ?? null,
        redemptionsCount: cp.redemptionsCount,
        revenueAttributed: cp.revenueAttributed,
      }))}
    />
  );
}

export default function PromosPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <PromosContent />
      </Suspense>
    </AppShell>
  );
}
