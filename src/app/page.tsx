import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import {
  MorningBriefClient,
  type ModuleHealthEntry,
} from "@/components/brief/morning-brief-client";

import { redirect } from "next/navigation";
import { resolveDefaultWorkspace } from "@/lib/rbac";

async function MorningBriefContent() {
  const ctx = await requirePageAuth();
  if (ctx.role !== "OWNER" && ctx.role !== "SUPER_ADMIN") {
    redirect(resolveDefaultWorkspace(ctx.role));
  }

  const [tenant, snapshot, actionItems] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.dailyBriefSnapshot.findFirst({
      where: { tenantId: ctx.tenantId },
      orderBy: { generatedAt: "desc" },
    }),
    prisma.actionItem.findMany({
      where: { tenantId: ctx.tenantId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  if (!tenant) {
    return <div className="p-6 text-sm">Venue not found.</div>;
  }

  const dateLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: tenant.timezone,
  }).format(new Date());

  const channelSplit = (snapshot?.channelSplitJson as Record<string, number> | null) ?? {};
  const moduleHealth =
    (snapshot?.moduleHealthJson as Record<string, ModuleHealthEntry> | null) ?? {};

  return (
    <MorningBriefClient
      tenantName={tenant.name}
      currencySymbol={tenant.currencySymbol}
      greeting={snapshot?.greeting ?? `Good morning, ${ctx.session.name.split(" ")[0]}`}
      dateLabel={dateLabel}
      coversBooked={snapshot?.coversBooked ?? 0}
      usualCovers={snapshot?.usualCovers ?? 0}
      totalOrders={snapshot?.totalOrders ?? 0}
      totalSales={snapshot?.totalSales ?? 0}
      channelSplit={channelSplit}
      moduleHealth={moduleHealth}
      actionItems={actionItems.map((a) => ({
        id: a.id,
        category: a.category,
        title: a.title,
        subtitle: a.subtitle,
        urgency: a.urgency,
        targetEntityType: a.targetEntityType,
        targetEntityId: a.targetEntityId,
      }))}
    />
  );
}

export default function HomePage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <MorningBriefContent />
      </Suspense>
    </AppShell>
  );
}
