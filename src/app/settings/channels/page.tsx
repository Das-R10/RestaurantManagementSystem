import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { ChannelsSettingsClient } from "@/components/settings/settings-views";

async function ChannelsContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER"]);
  const [tenant, settings] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId: ctx.tenantId } }),
  ]);
  if (!tenant || !settings) return null;

  return (
    <ChannelsSettingsClient
      tenantSlug={tenant.slug}
      enabledChannels={settings.enabledChannels}
      webhookSecret={settings.webhookSecret}
    />
  );
}

export default function ChannelsSettingsPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <ChannelsContent />
      </Suspense>
    </AppShell>
  );
}
