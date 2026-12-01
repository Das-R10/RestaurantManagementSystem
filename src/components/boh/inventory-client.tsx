"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Package, RefreshCw, CheckCircle2, Truck, UtensilsCrossed } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency } from "@/lib/format";

export function InventoryClient({
  ingredients,
  purchaseOrders,
  todayOrdersCount,
  currencySymbol,
}: {
  ingredients: Array<{
    id: string;
    name: string;
    unit: string;
    currentStock: number;
    parLevel: number;
    reorderThresholdPct: number;
    supplierName: string | null;
  }>;
  purchaseOrders: Array<{
    id: string;
    poNumber: string;
    status: string;
    totalEstimatedCost: number;
    supplierName: string;
    notes: string | null;
    items: Array<{
      id: string;
      ingredientName: string;
      quantity: number;
      unit: string;
      estimatedCost: number;
    }>;
  }>;
  todayOrdersCount: number;
  currencySymbol: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  async function callInvApi(payload: Record<string, unknown>, msg: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      setBanner(json.ok ? msg : json.error ?? "Failed");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#1C1917] dark:text-stone-100">
            Recipe-Linked Inventory (BOM) & Supplier POs
          </h1>
          <p className="text-sm text-[#57534E] dark:text-stone-400">
            Live stock deducted from today&apos;s <span className="font-mono font-semibold">{todayOrdersCount}</span> orders · Auto-drafts supplier POs below threshold.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/settings/menu">
            <Button variant="outline" size="sm">
              <UtensilsCrossed className="h-3.5 w-3.5" /> Configure Menu BOM
            </Button>
          </Link>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              callInvApi(
                { action: "SYNC_LOW_STOCK_POS" },
                "Checked stock thresholds and synced supplier draft POs.",
              )
            }
          >
            <RefreshCw className="h-3.5 w-3.5" /> Check Low Stock & Draft POs
          </Button>
        </div>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {banner}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Live Stock Bars */}
        <Card className="p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
              Live Ingredient Par Levels
            </h2>
            <span className="font-mono text-xs text-[#57534E]">
              From today&apos;s {todayOrdersCount} orders
            </span>
          </div>

          <div className="space-y-4">
            {ingredients.map((ing) => {
              const pct =
                ing.parLevel > 0
                  ? Math.min(100, Math.round((ing.currentStock / ing.parLevel) * 100))
                  : 100;
              const isCritical = pct < ing.reorderThresholdPct;
              const isWarning = !isCritical && pct < 40;
              return (
                <div key={ing.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#1C1917] dark:text-stone-100">
                        {ing.name}
                      </span>
                      {ing.supplierName && (
                        <span className="text-[11px] text-[#57534E]">
                          · {ing.supplierName}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono">
                      <span className="text-[#57534E]">
                        {ing.currentStock} / {ing.parLevel} {ing.unit}
                      </span>
                      <StatusBadge
                        tone={isCritical ? "rose" : isWarning ? "amber" : "emerald"}
                      >
                        {pct}%
                      </StatusBadge>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isCritical
                          ? "bg-rose-600"
                          : isWarning
                            ? "bg-amber-500"
                            : "bg-[#047857]"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Supplier PO Queue */}
        <Card className="lg:col-span-5 overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E7E5E4] px-5 py-3.5 dark:border-stone-800">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#C2410C]" />
              <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                Automated Supplier Purchase Orders
              </h2>
            </div>
          </div>

          <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
            {purchaseOrders.map((po) => (
              <div key={po.id} className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold">{po.poNumber}</span>
                      <span className="text-sm font-medium text-[#1C1917] dark:text-stone-100">
                        {po.supplierName}
                      </span>
                    </div>
                    {po.notes && (
                      <p className="mt-0.5 text-xs text-[#57534E]">{po.notes}</p>
                    )}
                  </div>
                  <StatusBadge
                    tone={
                      po.status === "RECEIVED" || po.status === "SENT"
                        ? "emerald"
                        : po.status === "DRAFT"
                          ? "amber"
                          : "slate"
                    }
                  >
                    {po.status}
                  </StatusBadge>
                </div>

                <ul className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-2.5 space-y-1 text-xs dark:border-stone-800 dark:bg-stone-950">
                  {po.items.map((item) => (
                    <li key={item.id} className="flex justify-between">
                      <span>{item.ingredientName}</span>
                      <span className="font-mono">
                        {item.quantity} {item.unit} ·{" "}
                        {formatCurrency(item.estimatedCost, currencySymbol)}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold">
                    Est. Total: {formatCurrency(po.totalEstimatedCost, currencySymbol)}
                  </span>
                  {po.status === "DRAFT" && (
                    <Button
                      size="sm"
                      variant="emerald"
                      disabled={busy}
                      onClick={() =>
                        callInvApi(
                          { action: "APPROVE_PO", purchaseOrderId: po.id },
                          `Approved ${po.poNumber} and dispatched order to ${po.supplierName}!`,
                        )
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve Order
                    </Button>
                  )}
                  {po.status === "SENT" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        callInvApi(
                          { action: "MARK_RECEIVED", purchaseOrderId: po.id },
                          `Marked ${po.poNumber} received and restocked inventory.`,
                        )
                      }
                    >
                      <Truck className="h-3.5 w-3.5" /> Mark Received
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
