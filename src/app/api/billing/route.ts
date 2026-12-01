import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { EXECUTIVE_ROLES, hasFeaturePermission } from "@/lib/rbac";
import {
  ensureDefaultTaxConfig,
  generateInvoiceForOrder,
  refundInvoicePayment,
  settleInvoicePayment,
} from "@/lib/services/billing";
import { buildEscPosReceiptText, dispatchToEscPosBridge } from "@/lib/printing/printer";

const billingPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("GENERATE_INVOICE"),
    orderId: z.string(),
    discountAmount: z.number().min(0).default(0),
    discountReason: z.string().optional(),
    taxConfigId: z.string().optional(),
  }),
  z.object({
    action: z.literal("SETTLE_PAYMENT"),
    invoiceId: z.string(),
    method: z.enum(["CASH", "UPI", "CARD", "SPLIT", "OTHER"]),
    amount: z.number().positive(),
    referenceCode: z.string().optional(),
  }),
  z.object({
    action: z.literal("REFUND_PAYMENT"),
    paymentId: z.string(),
    amount: z.number().positive(),
    reason: z.string().min(2),
  }),
  z.object({
    action: z.literal("SAVE_TAX_CONFIG"),
    taxConfigId: z.string().optional(),
    name: z.string().min(2),
    gstMode: z.boolean(),
    cgstRate: z.number().min(0).max(28),
    sgstRate: z.number().min(0).max(28),
    vatRate: z.number().min(0).max(30),
    serviceChargeRate: z.number().min(0).max(25),
    inclusiveOfTax: z.boolean(),
  }),
  z.object({
    action: z.literal("OPEN_CASH_DRAWER"),
    openingFloat: z.number().min(0),
  }),
  z.object({
    action: z.literal("CLOSE_CASH_DRAWER"),
    sessionId: z.string(),
    countedCash: z.number().min(0),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal("PRINT_RECEIPT"),
    invoiceId: z.string(),
  }),
]);

export async function GET() {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const taxConfigs = await ensureDefaultTaxConfig(tenantId);

  const [tenant, unbilledOrders, invoices, drawerSessions, todayPayments] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.order.findMany({
      where: {
        tenantId,
        status: { notIn: ["CANCELLED", "PENDING_APPROVAL"] },
        invoices: { none: { status: "PAID" } },
      },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.invoice.findMany({
      where: { tenantId },
      include: {
        order: { select: { orderNumber: true, tableCodeSnapshot: true, channel: true } },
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
      where: {
        tenantId,
        createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
      },
    }),
  ]);

  return NextResponse.json({
    ok: true,
    data: { tenant, taxConfigs, unbilledOrders, invoices, drawerSessions, todayPayments },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = billingPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid billing request" }, { status: 400 });
  }

  const { tenantId, userId, role, managerPermissions, employeeProfile } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "GENERATE_INVOICE") {
      const inv = await generateInvoiceForOrder({
        tenantId,
        orderId: data.orderId,
        discountAmount: data.discountAmount,
        discountReason: data.discountReason,
        taxConfigId: data.taxConfigId,
        issuedByUserId: userId,
      });
      return NextResponse.json({ ok: true, data: inv });
    }

    if (data.action === "SETTLE_PAYMENT") {
      const res = await settleInvoicePayment({
        tenantId,
        invoiceId: data.invoiceId,
        method: data.method,
        amount: data.amount,
        referenceCode: data.referenceCode,
        processedByUserId: userId,
      });
      return NextResponse.json({ ok: true, data: res });
    }

    if (data.action === "REFUND_PAYMENT") {
      const canRefund =
        hasFeaturePermission(role, managerPermissions, "canIssueRefunds") ||
        Boolean(employeeProfile?.canProcessRefunds);
      if (!canRefund) {
        return NextResponse.json(
          { ok: false, error: "Refund permission required. Ask Owner to grant refund access." },
          { status: 403 },
        );
      }
      const updated = await refundInvoicePayment({
        tenantId,
        paymentId: data.paymentId,
        amount: data.amount,
        reason: data.reason,
        actorUserId: userId,
      });
      return NextResponse.json({ ok: true, data: updated });
    }

    if (data.action === "SAVE_TAX_CONFIG") {
      if (!hasFeaturePermission(role, managerPermissions, "canManageSettings")) {
        return NextResponse.json({ ok: false, error: "Settings permission required" }, { status: 403 });
      }
      const saved = data.taxConfigId
        ? await prisma.taxConfiguration.updateMany({
            where: { id: data.taxConfigId, tenantId },
            data: {
              name: data.name,
              gstMode: data.gstMode,
              cgstRate: data.cgstRate,
              sgstRate: data.sgstRate,
              vatRate: data.vatRate,
              serviceChargeRate: data.serviceChargeRate,
              inclusiveOfTax: data.inclusiveOfTax,
            },
          })
        : await prisma.taxConfiguration.create({
            data: {
              tenantId,
              name: data.name,
              gstMode: data.gstMode,
              cgstRate: data.cgstRate,
              sgstRate: data.sgstRate,
              vatRate: data.vatRate,
              serviceChargeRate: data.serviceChargeRate,
              inclusiveOfTax: data.inclusiveOfTax,
              isDefault: false,
            },
          });
      return NextResponse.json({ ok: true, data: saved });
    }

    if (data.action === "OPEN_CASH_DRAWER") {
      const openExisting = await prisma.cashDrawerSession.findFirst({
        where: { tenantId, status: "OPEN" },
      });
      if (openExisting) {
        return NextResponse.json({ ok: false, error: "A cash drawer session is already open" }, { status: 409 });
      }
      const created = await prisma.cashDrawerSession.create({
        data: {
          tenantId,
          openedByUserId: userId,
          openingFloat: data.openingFloat,
          expectedCash: data.openingFloat,
          status: "OPEN",
        },
      });
      return NextResponse.json({ ok: true, data: created });
    }

    if (data.action === "CLOSE_CASH_DRAWER") {
      const session = await prisma.cashDrawerSession.findFirst({
        where: { id: data.sessionId, tenantId, status: "OPEN" },
      });
      if (!session) return NextResponse.json({ ok: false, error: "Open drawer session not found" }, { status: 404 });

      const cashPayments = await prisma.payment.findMany({
        where: {
          tenantId,
          method: "CASH",
          createdAt: { gte: session.openedAt },
        },
      });
      const netCashSales = cashPayments.reduce((s, p) => s + (p.amount - p.refundedAmount), 0);
      const expectedCash = Number((session.openingFloat + netCashSales).toFixed(2));
      const variance = Number((data.countedCash - expectedCash).toFixed(2));

      const closed = await prisma.cashDrawerSession.update({
        where: { id: session.id },
        data: {
          closedByUserId: userId,
          expectedCash,
          countedCash: data.countedCash,
          variance,
          status: "CLOSED",
          notes: data.notes,
          closedAt: new Date(),
        },
      });
      return NextResponse.json({ ok: true, data: closed });
    }

    if (data.action === "PRINT_RECEIPT") {
      const [invoice, tenant, settings] = await Promise.all([
        prisma.invoice.findFirst({
          where: { id: data.invoiceId, tenantId },
          include: { order: true, floorTable: true, items: true, payments: true },
        }),
        prisma.tenant.findUnique({ where: { id: tenantId } }),
        prisma.tenantSettings.findUnique({ where: { tenantId } }),
      ]);
      if (!invoice || !tenant) {
        return NextResponse.json({ ok: false, error: "Invoice not found" }, { status: 404 });
      }
      const receiptText = buildEscPosReceiptText({
        venueName: tenant.name,
        venueAddress: tenant.address,
        currencySymbol: tenant.currencySymbol,
        invoiceNumber: invoice.invoiceNumber,
        orderNumber: invoice.order.orderNumber,
        tableCode: invoice.floorTable?.code ?? invoice.order.tableCodeSnapshot,
        customerName: invoice.customerName,
        closedAt: (invoice.closedAt ?? invoice.createdAt).toISOString(),
        items: invoice.items,
        subtotal: invoice.subtotal,
        discountAmount: invoice.discountAmount,
        serviceCharge: invoice.serviceCharge,
        taxAmount: invoice.taxAmount,
        totalAmount: invoice.totalAmount,
        paidAmount: invoice.paidAmount,
        paymentMethods: invoice.payments.map((p) => p.method),
      });
      const printResult = await dispatchToEscPosBridge(settings?.escposBridgeUrl, {
        type: "RECEIPT",
        text: receiptText,
      });
      return NextResponse.json({ ok: true, data: { receiptText, printResult } });
    }

    return NextResponse.json({ ok: false, error: "Unsupported billing action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Billing action failed" },
      { status: 400 },
    );
  }
}
