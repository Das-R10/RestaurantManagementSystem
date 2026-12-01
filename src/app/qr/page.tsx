import React, { Suspense } from "react";
import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { EXECUTIVE_ROLES } from "@/lib/rbac";
import {
  computeQrSignature,
  ensureQrCodesForTenant,
  renderQrSvg,
} from "@/lib/services/qr";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { QrManagerClient } from "@/components/qr/qr-manager-client";

async function QrContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  const { tenantId, role } = ctx;
  const hdrs = await headers();
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host");
  const proto = hdrs.get("x-forwarded-proto") ?? (host?.startsWith("localhost") || host?.startsWith("127.0.0.1") ? "http" : "https");
  const origin = configuredOrigin || (host ? `${proto}://${host}` : "");

  const [tenant, settings, qrCodes, pendingOrders] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId }, select: { requireQrOrderApproval: true } }),
    ensureQrCodesForTenant(tenantId),
    prisma.order.findMany({
      where: { tenantId, status: "PENDING_APPROVAL" },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  if (!tenant) return null;

  const cards = await Promise.all(
    qrCodes.map(async (q) => {
      const sig = computeQrSignature(tenant.slug, q.floorTable.code, q.signatureSecret);
      const relativeUrl = `/order/${tenant.slug}?table=${encodeURIComponent(q.floorTable.code)}&sig=${sig}`;
      const svg = await renderQrSvg(`${origin}${relativeUrl}`);
      return {
        id: q.id,
        floorTableId: q.floorTableId,
        tableCode: q.floorTable.code,
        zone: q.floorTable.zone,
        capacity: q.floorTable.capacity,
        scanCount: q.scanCount,
        relativeUrl,
        svg,
      };
    }),
  );

  return (
    <QrManagerClient
      tenantName={tenant.name}
      currencySymbol={tenant.currencySymbol}
      canConfigure={EXECUTIVE_ROLES.includes(role)}
      requireQrOrderApproval={settings?.requireQrOrderApproval ?? false}
      cards={cards}
      pendingOrders={pendingOrders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        tableCode: o.tableCodeSnapshot,
        customerName: o.customerName,
        total: o.total,
        createdAt: o.createdAt.toISOString(),
        items: o.items.map((i) => ({ id: i.id, itemName: i.itemName, quantity: i.quantity })),
      }))}
    />
  );
}

export default function QrPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <QrContent />
      </Suspense>
    </AppShell>
  );
}
