import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { EXECUTIVE_ROLES, hasFeaturePermission } from "@/lib/rbac";
import { ensureDefaultTaxConfig } from "@/lib/services/billing";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { BillingClient } from "@/components/billing/billing-client";

async function BillingContent() {
  const ctx = await requirePageAuth(EXECUTIVE_ROLES);
  const { tenantId, role, managerPermissions, employeeProfile } = ctx;
  const taxConfigs = await ensureDefaultTaxConfig(tenantId);

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [tenant, unbilledOrders, invoices, drawerSessions, todayPayments] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.order.findMany({
      where: {
        tenantId,
        status: { notIn: ["CANCELLED", "PENDING_APPROVAL"] },
        invoices: { none: { status: "PAID" } },
      },
      include: { items: { where: { itemStatus: { not: "CANCELLED" } } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.invoice.findMany({
      where: { tenantId },
      include: {
        order: { select: { orderNumber: true } },
        floorTable: { select: { code: true } },
        items: true,
        payments: true,
      },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    prisma.cashDrawerSession.findMany({
      where: { tenantId },
      orderBy: { openedAt: "desc" },
      take: 10,
    }),
    prisma.payment.findMany({
      where: { tenantId, createdAt: { gte: startOfDay } },
    }),
  ]);

  if (!tenant) return null;

  const canIssueRefunds =
    hasFeaturePermission(role, managerPermissions, "canIssueRefunds") ||
    Boolean(employeeProfile?.canProcessRefunds);
  const canManageSettings = hasFeaturePermission(role, managerPermissions, "canManageSettings");

  const todaySummary = {
    cash: todayPayments
      .filter((p) => p.method === "CASH")
      .reduce((s, p) => s + p.amount, 0),
    upi: todayPayments
      .filter((p) => p.method === "UPI")
      .reduce((s, p) => s + p.amount, 0),
    card: todayPayments
      .filter((p) => p.method === "CARD")
      .reduce((s, p) => s + p.amount, 0),
    refunded: todayPayments.reduce((s, p) => s + p.refundedAmount, 0),
  };

  return (
    <BillingClient
      tenantName={tenant.name}
      currencySymbol={tenant.currencySymbol}
      canIssueRefunds={canIssueRefunds}
      canManageSettings={canManageSettings}
      taxConfigs={taxConfigs.map((t) => ({
        id: t.id,
        name: t.name,
        gstMode: t.gstMode,
        cgstRate: t.cgstRate,
        sgstRate: t.sgstRate,
        vatRate: t.vatRate,
        serviceChargeRate: t.serviceChargeRate,
        inclusiveOfTax: t.inclusiveOfTax,
        isDefault: t.isDefault,
      }))}
      unbilledOrders={unbilledOrders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        channel: o.channel,
        tableCodeSnapshot: o.tableCodeSnapshot,
        customerName: o.customerName,
        status: o.status,
        subtotal: o.subtotal,
        total: o.total,
        items: o.items.map((i) => ({
          id: i.id,
          itemName: i.itemName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
        })),
      }))}
      invoices={invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        orderNumber: inv.order.orderNumber,
        tableCode: inv.floorTable?.code ?? null,
        customerName: inv.customerName,
        subtotal: inv.subtotal,
        discountAmount: inv.discountAmount,
        serviceCharge: inv.serviceCharge,
        taxAmount: inv.taxAmount,
        taxBreakdownJson: (inv.taxBreakdownJson as Record<string, number> | null) ?? null,
        totalAmount: inv.totalAmount,
        paidAmount: inv.paidAmount,
        status: inv.status,
        createdAt: inv.createdAt.toISOString(),
        closedAt: inv.closedAt?.toISOString() ?? null,
        items: inv.items.map((it) => ({
          id: it.id,
          description: it.description,
          quantity: it.quantity,
          lineTotal: it.lineTotal,
        })),
        payments: inv.payments.map((p) => ({
          id: p.id,
          method: p.method,
          amount: p.amount,
          status: p.status,
          referenceCode: p.referenceCode,
          refundedAmount: p.refundedAmount,
        })),
      }))}
      drawerSessions={drawerSessions.map((d) => ({
        id: d.id,
        openingFloat: d.openingFloat,
        expectedCash: d.expectedCash,
        countedCash: d.countedCash,
        variance: d.variance,
        status: d.status,
        openedAt: d.openedAt.toISOString(),
        closedAt: d.closedAt?.toISOString() ?? null,
      }))}
      todaySummary={todaySummary}
    />
  );
}

export default function BillingPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <BillingContent />
      </Suspense>
    </AppShell>
  );
}
