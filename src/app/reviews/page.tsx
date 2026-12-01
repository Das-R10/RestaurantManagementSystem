import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { ReviewsClient } from "@/components/foh/reviews-client";

import { EXECUTIVE_ROLES } from "@/lib/rbac";

async function ReviewsContent() {
  const ctx = await requirePageAuth(EXECUTIVE_ROLES);
  const [tenant, settings, reviews] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId } }),
    prisma.reviewFeedback.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  if (!tenant) return null;

  return (
    <ReviewsClient
      googleReviewUrl={tenant.googleReviewUrl}
      checkInHour={settings?.reviewCheckInHour ?? 9}
      keepPublicLinkVisible={settings?.keepPublicReviewLinkVisible ?? true}
      timezone={tenant.timezone}
      reviews={reviews.map((r) => ({
        id: r.id,
        guestName: r.guestName,
        guestPhone: r.guestPhone,
        rating: r.rating,
        comment: r.comment,
        sentiment: r.sentiment,
        routeStatus: r.routeStatus,
        ownerReply: r.ownerReply,
        voucherCode: r.voucherCode,
        createdAt: r.createdAt.toISOString(),
      }))}
    />
  );
}

export default function ReviewsPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <ReviewsContent />
      </Suspense>
    </AppShell>
  );
}
