import React, { Suspense } from "react";
import Link from "next/link";
import { Building2, ArrowRight } from "lucide-react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { Card, PageSkeleton, StatusBadge } from "@/components/ui/primitives";
import {
  MorningBriefClient,
  type ModuleHealthEntry,
} from "@/components/brief/morning-brief-client";
import { formatCurrency } from "@/lib/format";

async function OwnerDashboardContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER"]);

  const branchIds = ctx.authorizedBranches.map((b) => b.id);
  const showBranchOverview = branchIds.length > 1;

  const [tenant, snapshot, actionItems, branchSummaries] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.dailyBriefSnapshot.findFirst({
      where: { tenantId: ctx.tenantId },
      orderBy: { generatedAt: "desc" },
    }),
    prisma.actionItem.findMany({
      where: { tenantId: ctx.tenantId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    }),
    showBranchOverview
      ? prisma.tenant.findMany({
          where: { id: { in: branchIds }, isActive: true },
          include: {
            _count: { select: { orders: true, reservations: true, actionItems: true } },
            dailyBriefSnapshots: {
              orderBy: { generatedAt: "desc" },
              take: 1,
            },
          },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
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
    <div className="space-y-6">
      {showBranchOverview && branchSummaries.length > 1 && (
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#C2410C]" />
              <h2 className="text-sm font-semibold">Multi-Branch Overview ({branchSummaries.length} Locations)</h2>
            </div>
            <Link href="/employees" className="inline-flex items-center gap-1 text-xs font-medium text-[#C2410C] hover:underline">
              Manage Team &amp; Branch Access <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {branchSummaries.map((b) => {
              const latest = b.dailyBriefSnapshots[0];
              const isCurrent = b.id === ctx.tenantId;
              return (
                <div
                  key={b.id}
                  className={`rounded-lg border p-3 ${isCurrent ? "border-[#C2410C] bg-orange-50/30" : "border-[#E7E5E4] bg-[#FAFAF9]"}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{b.name}</span>
                    {isCurrent && <StatusBadge tone="terracotta">Active</StatusBadge>}
                  </div>
                  <p className="mt-1 font-mono text-sm font-semibold">
                    {formatCurrency(latest?.totalSales ?? 0, b.currencySymbol)}
                    <span className="ml-2 text-xs font-normal text-[#57534E]">
                      {b._count.orders} orders · {b._count.reservations} bookings
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        </Card>
      )}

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
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <OwnerDashboardContent />
      </Suspense>
    </AppShell>
  );
}
