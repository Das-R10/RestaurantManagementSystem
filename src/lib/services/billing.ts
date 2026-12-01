import type { PaymentMethod, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { publishOutboxEvent } from "@/lib/services/events";
import { deductBomForOrder } from "@/lib/services/inventory";

export async function ensureDefaultTaxConfig(tenantId: string) {
  let configs = await prisma.taxConfiguration.findMany({
    where: { tenantId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });

  if (configs.length === 0) {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    const isIndia = tenant?.countryCode === "IN" || tenant?.currency === "INR";
    await prisma.taxConfiguration.create({
      data: {
        tenantId,
        name: isIndia ? "Restaurant GST (5%)" : "Standard Service Tax (9%)",
        gstMode: isIndia,
        cgstRate: isIndia ? 2.5 : 0,
        sgstRate: isIndia ? 2.5 : 0,
        vatRate: isIndia ? 0 : 9,
        serviceChargeRate: 0,
        inclusiveOfTax: false,
        isDefault: true,
      },
    });
    configs = await prisma.taxConfiguration.findMany({
      where: { tenantId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
  }
  return configs;
}

export async function generateInvoiceForOrder(input: {
  tenantId: string;
  orderId: string;
  discountAmount?: number;
  discountReason?: string;
  taxConfigId?: string;
  issuedByUserId: string;
}) {
  await ensureDefaultTaxConfig(input.tenantId);

  const existingOpen = await prisma.invoice.findFirst({
    where: {
      tenantId: input.tenantId,
      orderId: input.orderId,
      status: { in: ["OPEN", "PARTIALLY_PAID"] },
    },
    include: { items: true, payments: true },
  });
  if (existingOpen && !input.discountAmount) {
    return existingOpen;
  }

  const [order, taxConfigs] = await Promise.all([
    prisma.order.findFirst({
      where: { id: input.orderId, tenantId: input.tenantId },
      include: { items: { where: { itemStatus: { not: "CANCELLED" } } } },
    }),
    prisma.taxConfiguration.findMany({ where: { tenantId: input.tenantId } }),
  ]);

  if (!order) throw new Error("Order not found for tenant.");
  if (order.items.length === 0) throw new Error("Order has no billable items.");

  const taxCfg =
    (input.taxConfigId ? taxConfigs.find((t) => t.id === input.taxConfigId) : undefined) ??
    taxConfigs.find((t) => t.isDefault) ??
    taxConfigs[0];

  const subtotal = Number(
    order.items.reduce((s, it) => s + it.unitPrice * it.quantity, 0).toFixed(2),
  );
  const discount = Math.min(subtotal, Math.max(0, Number(input.discountAmount ?? 0)));
  const netBase = Math.max(0, subtotal - discount);

  const serviceChargeRate = taxCfg?.serviceChargeRate ?? 0;
  const serviceCharge = Number(((netBase * serviceChargeRate) / 100).toFixed(2));
  const taxableBase = netBase + serviceCharge;

  let taxAmount = 0;
  const breakdown: Record<string, number> = {};
  if (taxCfg) {
    if (taxCfg.gstMode) {
      const cgst = Number(((taxableBase * taxCfg.cgstRate) / 100).toFixed(2));
      const sgst = Number(((taxableBase * taxCfg.sgstRate) / 100).toFixed(2));
      breakdown[`CGST ${taxCfg.cgstRate}%`] = cgst;
      breakdown[`SGST ${taxCfg.sgstRate}%`] = sgst;
      taxAmount = Number((cgst + sgst).toFixed(2));
    } else if (taxCfg.vatRate > 0) {
      const vat = Number(((taxableBase * taxCfg.vatRate) / 100).toFixed(2));
      breakdown[`Tax ${taxCfg.vatRate}%`] = vat;
      taxAmount = vat;
    }
  }

  const totalAmount = taxCfg?.inclusiveOfTax
    ? Number(taxableBase.toFixed(2))
    : Number((taxableBase + taxAmount).toFixed(2));

  return prisma.$transaction(async (tx) => {
    if (existingOpen) {
      return tx.invoice.update({
        where: { id: existingOpen.id },
        data: {
          subtotal,
          discountAmount: discount,
          discountReason: input.discountReason ?? null,
          serviceCharge,
          taxAmount,
          taxBreakdownJson: breakdown as Prisma.InputJsonValue,
          totalAmount,
        },
        include: { items: true, payments: true },
      });
    }

    const existingCount = await tx.invoice.count({ where: { tenantId: input.tenantId } });
    const invoiceNumber = `INV-${1001 + existingCount}`;

    const invoice = await tx.invoice.create({
      data: {
        tenantId: input.tenantId,
        invoiceNumber,
        orderId: order.id,
        floorTableId: order.floorTableId,
        customerName: order.customerName,
        customerPhone: order.customerPhone === "DINE_IN" ? null : order.customerPhone,
        subtotal,
        discountAmount: discount,
        discountReason: input.discountReason ?? null,
        serviceCharge,
        taxAmount,
        taxBreakdownJson: breakdown as Prisma.InputJsonValue,
        totalAmount,
        paidAmount: 0,
        status: "OPEN",
        issuedByUserId: input.issuedByUserId,
        items: {
          create: order.items.map((it) => ({
            tenantId: input.tenantId,
            orderItemId: it.id,
            description: it.modifiers ? `${it.itemName} (${it.modifiers})` : it.itemName,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            lineTotal: Number((it.unitPrice * it.quantity).toFixed(2)),
          })),
        },
      },
      include: { items: true, payments: true },
    });

    return invoice;
  });
}

export async function settleInvoicePayment(input: {
  tenantId: string;
  invoiceId: string;
  method: PaymentMethod;
  amount: number;
  referenceCode?: string;
  processedByUserId: string;
}) {
  if (input.amount <= 0) throw new Error("Payment amount must be positive.");

  const invoice = await prisma.invoice.findFirst({
    where: { id: input.invoiceId, tenantId: input.tenantId },
    include: { order: true, floorTable: true },
  });
  if (!invoice) throw new Error("Invoice not found for tenant.");
  if (invoice.status === "PAID" || invoice.status === "VOID") {
    throw new Error(`Invoice ${invoice.invoiceNumber} is already ${invoice.status}.`);
  }

  const remaining = Math.max(0, Number((invoice.totalAmount - invoice.paidAmount).toFixed(2)));
  const appliedAmount = Math.min(remaining, Number(input.amount.toFixed(2)));
  const nextPaid = Number((invoice.paidAmount + appliedAmount).toFixed(2));
  const fullyPaid = nextPaid >= Number((invoice.totalAmount - 0.01).toFixed(2));

  const providerName =
    input.method === "CASH"
      ? "CASH_DRAWER"
      : input.method === "UPI"
        ? "UPI_SANDBOX"
        : input.method === "CARD"
          ? "CARD_SANDBOX"
          : "POS_TERMINAL";

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.create({
      data: {
        tenantId: input.tenantId,
        invoiceId: invoice.id,
        method: input.method,
        amount: appliedAmount,
        status: "COMPLETED",
        referenceCode: input.referenceCode?.trim() || `${input.method}-${Date.now().toString().slice(-6)}`,
        provider: providerName,
        processedByUserId: input.processedByUserId,
        transactions: {
          create: {
            tenantId: input.tenantId,
            eventType: "CAPTURE",
            amount: appliedAmount,
            providerTxId: `tx_${Date.now()}`,
            status: "SUCCESS",
            rawMetaJson: { mode: "SANDBOX", method: input.method },
          },
        },
      },
    });

    const updatedInvoice = await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        paidAmount: nextPaid,
        status: fullyPaid ? "PAID" : "PARTIALLY_PAID",
        ...(fullyPaid ? { closedAt: new Date() } : {}),
      },
      include: { items: true, payments: true },
    });

    if (fullyPaid) {
      await tx.order.updateMany({
        where: { id: invoice.orderId, tenantId: input.tenantId },
        data: { status: "COMPLETED" },
      });
      await tx.orderStatusHistory.create({
        data: {
          tenantId: input.tenantId,
          orderId: invoice.orderId,
          fromStatus: invoice.order.status,
          toStatus: "COMPLETED",
          changedByUserId: input.processedByUserId,
          reason: `Invoice ${invoice.invoiceNumber} settled`,
        },
      });

      if (invoice.floorTableId) {
        await tx.floorTable.updateMany({
          where: { id: invoice.floorTableId, tenantId: input.tenantId },
          data: { status: "CLEANING" },
        });
        await publishOutboxEvent(tx, {
          tenantId: input.tenantId,
          topic: "table.updated",
          aggregateType: "FloorTable",
          aggregateId: invoice.floorTableId,
          payload: { tableId: invoice.floorTableId, status: "CLEANING" },
        });
      }

      await publishOutboxEvent(tx, {
        tenantId: input.tenantId,
        topic: "bill.settled",
        aggregateType: "Invoice",
        aggregateId: invoice.id,
        payload: {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          orderId: invoice.orderId,
          totalAmount: updatedInvoice.totalAmount,
          method: input.method,
        },
      });
    }

    return { payment, invoice: updatedInvoice };
  });

  if (fullyPaid && !invoice.order.bomDeducted) {
    await deductBomForOrder(input.tenantId, invoice.orderId);
  }

  return result;
}

export async function refundInvoicePayment(input: {
  tenantId: string;
  paymentId: string;
  amount: number;
  reason: string;
  actorUserId: string;
}) {
  const payment = await prisma.payment.findFirst({
    where: { id: input.paymentId, tenantId: input.tenantId },
    include: { invoice: true },
  });
  if (!payment) throw new Error("Payment record not found.");

  const maxRefundable = Number((payment.amount - payment.refundedAmount).toFixed(2));
  if (input.amount <= 0 || input.amount > maxRefundable) {
    throw new Error(`Refund amount must be between 0 and ${maxRefundable}.`);
  }

  const nextRefunded = Number((payment.refundedAmount + input.amount).toFixed(2));
  const fullRefund = nextRefunded >= payment.amount;

  return prisma.$transaction(async (tx) => {
    const updatedPayment = await tx.payment.update({
      where: { id: payment.id },
      data: {
        refundedAmount: nextRefunded,
        refundReason: input.reason,
        status: fullRefund ? "REFUNDED" : "PARTIAL_REFUND",
        transactions: {
          create: {
            tenantId: input.tenantId,
            eventType: "REFUND",
            amount: input.amount,
            providerTxId: `ref_${Date.now()}`,
            status: "SUCCESS",
            rawMetaJson: { reason: input.reason },
          },
        },
      },
    });

    const nextPaidAmount = Math.max(0, Number((payment.invoice.paidAmount - input.amount).toFixed(2)));
    await tx.invoice.update({
      where: { id: payment.invoiceId },
      data: {
        paidAmount: nextPaidAmount,
        status: nextPaidAmount <= 0 ? "REFUNDED" : "PARTIALLY_PAID",
      },
    });

    await publishOutboxEvent(tx, {
      tenantId: input.tenantId,
      topic: "bill.refunded",
      aggregateType: "Payment",
      aggregateId: payment.id,
      payload: { paymentId: payment.id, amount: input.amount, reason: input.reason },
    });

    return updatedPayment;
  });
}
