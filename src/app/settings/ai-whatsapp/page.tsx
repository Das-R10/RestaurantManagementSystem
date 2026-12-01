import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { AiWhatsappSettingsClient } from "@/components/settings/settings-views";

async function AiWhatsappContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER"]);
  const tenant = await prisma.tenant.findUnique({
    where: { id: ctx.tenantId },
    include: { settings: true },
  });
  if (!tenant || !tenant.settings) return null;

  return (
    <AiWhatsappSettingsClient
      tenant={{
        name: tenant.name,
        address: tenant.address,
        mapsUrl: tenant.mapsUrl,
        googleReviewUrl: tenant.googleReviewUrl,
        currency: tenant.currency,
        currencySymbol: tenant.currencySymbol,
        timezone: tenant.timezone,
      }}
      settings={{
        autopilotEnabled: tenant.settings.autopilotEnabled,
        autoSendDipPromos: tenant.settings.autoSendDipPromos,
        keepPublicReviewLinkVisible: tenant.settings.keepPublicReviewLinkVisible,
        preBookingPingHours: tenant.settings.preBookingPingHours,
        noShowGraceMinutes: tenant.settings.noShowGraceMinutes,
        dipThresholdPct: tenant.settings.dipThresholdPct,
        whatsappMode: tenant.settings.whatsappMode,
        whatsappPhoneNumberId: tenant.settings.whatsappPhoneNumberId,
      }}
    />
  );
}

export default function AiWhatsappSettingsPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <AiWhatsappContent />
      </Suspense>
    </AppShell>
  );
}
