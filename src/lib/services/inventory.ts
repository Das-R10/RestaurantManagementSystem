import { prisma } from "@/lib/db";
import { dispatchWhatsAppMessage } from "@/lib/messaging/whatsapp";

export async function deductBomForOrder(tenantId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, tenantId },
    include: {
      items: {
        include: {
          menuItem: {
            include: {
              recipeBomItems: true,
            },
          },
        },
      },
    },
  });

  if (!order) throw new Error("Order not found for tenant.");
  if (order.bomDeducted) return { deducted: false, reason: "Already deducted" };

  // Aggregate total required quantity per ingredientId
  const deductions = new Map<string, number>();
  for (const orderItem of order.items) {
    if (!orderItem.menuItem) continue;
    for (const bom of orderItem.menuItem.recipeBomItems) {
      const prev = deductions.get(bom.ingredientId) ?? 0;
      deductions.set(bom.ingredientId, prev + bom.quantityPerUnit * orderItem.quantity);
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const [ingredientId, qtyToDeduct] of deductions.entries()) {
      const ingredient = await tx.ingredient.findFirst({
        where: { id: ingredientId, tenantId },
      });
      if (!ingredient) continue;
      const nextStock = Math.max(0, Number((ingredient.currentStock - qtyToDeduct).toFixed(3)));
      await tx.ingredient.updateMany({
        where: { id: ingredientId, tenantId },
        data: {
          currentStock: nextStock,
          lastDeductedAt: new Date(),
        },
      });
    }

    await tx.order.updateMany({
      where: { id: order.id, tenantId },
      data: { bomDeducted: true },
    });
  });

  const poResult = await syncLowStockPurchaseOrders(tenantId);
  return { deducted: true, ingredientsUpdated: deductions.size, poResult };
}

export async function syncLowStockPurchaseOrders(tenantId: string) {
  const [tenant, settings, ingredients] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId } }),
    prisma.ingredient.findMany({
      where: { tenantId },
      include: { supplier: true },
    }),
  ]);

  if (!tenant) throw new Error("Tenant not found");
  if (settings && !settings.autoCreateDraftPOs) {
    return { createdPOs: [] };
  }

  const lowItems = ingredients.filter((ing) => {
    if (ing.parLevel <= 0) return false;
    const pct = (ing.currentStock / ing.parLevel) * 100;
    return pct < ing.reorderThresholdPct && ing.supplierId;
  });

  // Group low items by supplierId
  const bySupplier = new Map<string, typeof lowItems>();
  for (const item of lowItems) {
    if (!item.supplierId) continue;
    const list = bySupplier.get(item.supplierId) ?? [];
    list.push(item);
    bySupplier.set(item.supplierId, list);
  }

  const createdOrUpdatedPOs: string[] = [];

  for (const [supplierId, items] of bySupplier.entries()) {
    const supplier = items[0]?.supplier;
    if (!supplier) continue;

    // Reuse existing DRAFT PO for this supplier if present
    let draftPo = await prisma.purchaseOrder.findFirst({
      where: { tenantId, supplierId, status: "DRAFT" },
      include: { items: true },
    });

    const lineItems = items.map((ing) => {
      const deficit = Math.max(ing.packSize, ing.parLevel - ing.currentStock);
      const packs = Math.ceil(deficit / Math.max(1, ing.packSize));
      const qty = Number((packs * ing.packSize).toFixed(2));
      const estimatedCost = Number((qty * ing.unitCost).toFixed(2));
      return {
        ingredientId: ing.id,
        ingredientName: ing.name,
        quantity: qty,
        unit: ing.unit,
        estimatedCost,
      };
    });

    const totalCost = Number(
      lineItems.reduce((sum, li) => sum + li.estimatedCost, 0).toFixed(2),
    );

    if (!draftPo) {
      const existingPOs = await prisma.purchaseOrder.findMany({
        where: { tenantId },
        select: { poNumber: true },
      });
      const maxPoNum = existingPOs.reduce((max, p) => {
        const num = Number.parseInt(p.poNumber.replace(/[^0-9]/g, ""), 10);
        return Number.isFinite(num) && num > max ? num : max;
      }, 100);
      const poNumber = `PO-${maxPoNum + 1}`;
      draftPo = await prisma.purchaseOrder.create({
        data: {
          tenantId,
          supplierId,
          poNumber,
          status: "DRAFT",
          totalEstimatedCost: totalCost,
          notes: `Auto-drafted for ${items.length} low-stock item(s).`,
          items: {
            create: lineItems.map((li) => ({
              tenantId,
              ingredientId: li.ingredientId,
              quantity: li.quantity,
              unit: li.unit,
              estimatedCost: li.estimatedCost,
            })),
          },
        },
        include: { items: true },
      });

      await prisma.actionItem.create({
        data: {
          tenantId,
          category: "PURCHASE_ORDER",
          title: `Approve Supplier ${poNumber} · ${supplier.name}`,
          subtitle: `${lineItems.map((l) => `${l.ingredientName} (${l.quantity} ${l.unit})`).join(", ")} · Est. ${tenant.currencySymbol}${totalCost}`,
          urgency: "HIGH",
          status: "PENDING",
          targetEntityType: "PurchaseOrder",
          targetEntityId: draftPo.id,
          payloadJson: { poNumber, estimatedCost: totalCost },
        },
      });
    } else {
      await prisma.purchaseOrderItem.deleteMany({
        where: { purchaseOrderId: draftPo.id, tenantId },
      });
      await prisma.purchaseOrderItem.createMany({
        data: lineItems.map((li) => ({
          tenantId,
          purchaseOrderId: draftPo!.id,
          ingredientId: li.ingredientId,
          quantity: li.quantity,
          unit: li.unit,
          estimatedCost: li.estimatedCost,
        })),
      });
      await prisma.purchaseOrder.updateMany({
        where: { id: draftPo.id, tenantId },
        data: { totalEstimatedCost: totalCost },
      });
    }

    createdOrUpdatedPOs.push(draftPo.id);
  }

  return { createdPOs: createdOrUpdatedPOs };
}

export async function approveAndSendPurchaseOrder(
  tenantId: string,
  purchaseOrderId: string,
  userId?: string,
) {
  const [tenant, po] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.purchaseOrder.findFirst({
      where: { id: purchaseOrderId, tenantId },
      include: {
        supplier: true,
        items: { include: { ingredient: true } },
      },
    }),
  ]);

  if (!tenant || !po) throw new Error("Purchase order not found for tenant.");

  await prisma.purchaseOrder.updateMany({
    where: { id: po.id, tenantId },
    data: {
      status: "SENT",
      approvedByUserId: userId,
      sentAt: new Date(),
    },
  });

  await prisma.actionItem.updateMany({
    where: {
      tenantId,
      targetEntityType: "PurchaseOrder",
      targetEntityId: po.id,
      status: "PENDING",
    },
    data: {
      status: "RESOLVED",
      resolvedAt: new Date(),
      resolvedByUserId: userId,
    },
  });

  const itemSummary = po.items
    .map((item) => `• ${item.ingredient.name}: ${item.quantity} ${item.unit}`)
    .join("\n");

  await dispatchWhatsAppMessage({
    tenantId,
    customerPhone: po.supplier.phone,
    customerName: `${po.supplier.name} (Supplier)`,
    senderType: "SYSTEM",
    toolUsed: "send_supplier_purchase_order",
    body: `[${tenant.name}] Approved Purchase Order ${po.poNumber}:\n${itemSummary}\nTotal Est: ${tenant.currencySymbol}${po.totalEstimatedCost}. Please confirm delivery window.`,
  });

  return prisma.purchaseOrder.findFirst({
    where: { id: po.id, tenantId },
    include: { supplier: true, items: { include: { ingredient: true } } },
  });
}
