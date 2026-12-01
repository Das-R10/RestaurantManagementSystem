import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { verifyTableQrToken } from "@/lib/services/qr";
import { PageSkeleton } from "@/components/ui/primitives";
import { StorefrontClient } from "@/components/storefront/storefront-client";

async function StorefrontLoader({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ table?: string; sig?: string }>;
}) {
  const [{ tenantSlug }, sp] = await Promise.all([params, searchParams]);
  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    include: {
      settings: { select: { requireQrOrderApproval: true } },
      menuItems: {
        where: { isAvailable: true },
        orderBy: [{ category: "asc" }, { name: "asc" }],
      },
    },
  });

  if (!tenant || !tenant.isActive) notFound();

  let verifiedTable: { id: string; code: string; zone: string } | null = null;
  let qrWarning: string | null = null;

  if (sp.table || sp.sig) {
    const verification = await verifyTableQrToken(tenantSlug, sp.table, sp.sig, true);
    if (verification.valid) {
      verifiedTable = {
        id: verification.table.id,
        code: verification.table.code,
        zone: verification.table.zone,
      };
    } else {
      qrWarning = verification.reason;
    }
  }

  return (
    <StorefrontClient
      tenant={{
        name: tenant.name,
        slug: tenant.slug,
        address: tenant.address,
        mapsUrl: tenant.mapsUrl,
        currencySymbol: tenant.currencySymbol,
        logoUrl: tenant.logoUrl,
        brandColor: tenant.brandColor,
        requireQrOrderApproval: tenant.settings?.requireQrOrderApproval ?? false,
      }}
      verifiedTable={verifiedTable}
      qrSig={sp.sig ?? null}
      qrWarning={qrWarning}
      menuItems={tenant.menuItems.map((m) => ({
        id: m.id,
        name: m.name,
        category: m.category,
        price: m.price,
        description: m.description,
        imageUrl: m.imageUrl,
        modifiers: Array.isArray(m.modifiersJson) ? (m.modifiersJson as string[]) : [],
      }))}
    />
  );
}

export default function StorefrontPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ table?: string; sig?: string }>;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StorefrontLoader params={params} searchParams={searchParams} />
    </Suspense>
  );
}
