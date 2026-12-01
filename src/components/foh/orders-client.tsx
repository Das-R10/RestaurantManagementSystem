"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Printer, Tv, Truck, ChefHat, CheckCircle2, ExternalLink } from "lucide-react";
import { Button, Card, StatusBadge, type BadgeTone } from "@/components/ui/primitives";
import { formatCurrency, formatTimeShort } from "@/lib/format";

export interface OrderDTO {
  id: string;
  orderNumber: string;
  channel: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string | null;
  fulfillmentType: string;
  status: string;
  total: number;
  pickupEta: string | null;
  bomDeducted: boolean;
  createdAt: string;
  items: Array<{
    id: string;
    itemName: string;
    quantity: number;
    unitPrice: number;
    modifiers: string | null;
  }>;
}

const CHANNEL_BADGE: Record<string, { label: string; tone: BadgeTone }> = {
  SWIGGY: { label: "Swiggy", tone: "terracotta" },
  ZOMATO: { label: "Zomato", tone: "rose" },
  GRABFOOD: { label: "GrabFood", tone: "emerald" },
  FOODPANDA: { label: "Foodpanda", tone: "rose" },
  UBEREATS: { label: "UberEats", tone: "emerald" },
  DIRECT_WEB: { label: "Direct Web", tone: "slate" },
};

const TABS = ["ALL", "NEW", "PREPARING", "READY", "OUT_FOR_DELIVERY", "COMPLETED"] as const;

export function OrdersClient({
  orders,
  currencySymbol,
  timezone,
  tenantSlug,
  tenantName,
}: {
  orders: OrderDTO[];
  currencySymbol: string;
  timezone: string;
  tenantSlug: string;
  tenantName: string;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<string>("ALL");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [kotOrder, setKotOrder] = useState<OrderDTO | null>(null);

  const filtered =
    activeTab === "ALL" ? orders : orders.filter((o) => o.status === activeTab);

  async function advanceOrder(orderId: string, nextStatus: string) {
    setBusyId(orderId);
    try {
      await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ADVANCE_STATUS", orderId, status: nextStatus }),
      });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#1C1917] dark:text-stone-100">
            Unified Multi-Channel Orders
          </h1>
          <p className="text-sm text-[#57534E] dark:text-stone-400">
            Aggregators & Direct Web orders normalized in one live queue with automatic KOT & BOM stock deduction.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/order/${tenantSlug}`} target="_blank">
            <Button variant="outline" size="sm">
              <ExternalLink className="h-3.5 w-3.5" /> Public Order Storefront
            </Button>
          </Link>
          <Link href="/kds">
            <Button variant="primary" size="sm">
              <Tv className="h-4 w-4" /> Open Kitchen Display (KDS)
            </Button>
          </Link>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#E7E5E4] pb-3 dark:border-stone-800">
        {TABS.map((tab) => {
          const count =
            tab === "ALL"
              ? orders.length
              : orders.filter((o) => o.status === tab).length;
          return (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                activeTab === tab
                  ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                  : "bg-white border border-[#E7E5E4] text-[#57534E] hover:bg-stone-50 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300"
              }`}
            >
              <span>{tab.replaceAll("_", " ")}</span>
              <span className="font-mono opacity-75">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Order Cards Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((order) => {
          const channelMeta = CHANNEL_BADGE[order.channel] ?? {
            label: order.channel,
            tone: "slate" as const,
          };
          const isBusy = busyId === order.id;

          return (
            <Card key={order.id} className="flex flex-col justify-between p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-bold text-[#1C1917] dark:text-stone-100">
                      {order.orderNumber}
                    </span>
                    <StatusBadge tone={channelMeta.tone}>{channelMeta.label}</StatusBadge>
                  </div>
                  <StatusBadge
                    tone={
                      order.status === "READY" || order.status === "COMPLETED"
                        ? "emerald"
                        : order.status === "NEW"
                          ? "amber"
                          : "slate"
                    }
                  >
                    {order.status.replaceAll("_", " ")}
                  </StatusBadge>
                </div>

                <div className="mt-2 flex items-center justify-between text-xs text-[#57534E] dark:text-stone-400">
                  <span>
                    {order.customerName} · {order.fulfillmentType}
                  </span>
                  {order.pickupEta && (
                    <span className="font-mono">
                      ETA {formatTimeShort(order.pickupEta, timezone)}
                    </span>
                  )}
                </div>

                <ul className="mt-3 space-y-1.5 border-y border-[#E7E5E4] py-3 dark:border-stone-800">
                  {order.items.map((item) => (
                    <li key={item.id} className="text-xs">
                      <div className="flex justify-between font-medium text-[#1C1917] dark:text-stone-100">
                        <span>
                          <span className="font-mono">{item.quantity}x</span> {item.itemName}
                        </span>
                        <span className="font-mono">
                          {formatCurrency(item.unitPrice * item.quantity, currencySymbol)}
                        </span>
                      </div>
                      {item.modifiers && (
                        <p className="pl-5 text-[11px] text-[#C2410C]">— {item.modifiers}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#57534E]">
                    {order.bomDeducted ? "BOM stock deducted" : "Pending kitchen prep"}
                  </span>
                  <span className="font-mono text-sm font-bold text-[#1C1917] dark:text-stone-100">
                    {formatCurrency(order.total, currencySymbol)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {order.status === "NEW" && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={isBusy}
                      onClick={() => advanceOrder(order.id, "PREPARING")}
                      className="flex-1"
                    >
                      <ChefHat className="h-3.5 w-3.5" /> Accept & Prep
                    </Button>
                  )}
                  {order.status === "PREPARING" && (
                    <Button
                      size="sm"
                      variant="emerald"
                      disabled={isBusy}
                      onClick={() => advanceOrder(order.id, "READY")}
                      className="flex-1"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Mark Ready
                    </Button>
                  )}
                  {order.status === "READY" && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={isBusy}
                      onClick={() => advanceOrder(order.id, "OUT_FOR_DELIVERY")}
                      className="flex-1"
                    >
                      <Truck className="h-3.5 w-3.5" /> Dispatch Rider
                    </Button>
                  )}
                  {order.status === "OUT_FOR_DELIVERY" && (
                    <Button
                      size="sm"
                      variant="emerald"
                      disabled={isBusy}
                      onClick={() => advanceOrder(order.id, "COMPLETED")}
                      className="flex-1"
                    >
                      Complete Order
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setKotOrder(order);
                      setTimeout(() => window.print(), 100);
                    }}
                    title="Print Thermal KOT"
                  >
                    <Printer className="h-3.5 w-3.5" /> KOT
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Hidden/Modal Printable Thermal KOT */}
      {kotOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4 print:static print:bg-transparent">
          <div className="w-80 rounded-lg border border-stone-300 bg-white p-5 font-mono text-xs text-black shadow-xl">
            <div className="text-center border-b border-dashed border-stone-400 pb-2">
              <p className="font-bold text-sm">{tenantName}</p>
              <p>KITCHEN ORDER TICKET</p>
              <p className="mt-1 text-base font-bold">
                {kotOrder.orderNumber} · {kotOrder.channel}
              </p>
            </div>
            <div className="my-3 space-y-1.5 border-b border-dashed border-stone-400 pb-3">
              {kotOrder.items.map((i) => (
                <div key={i.id}>
                  <p className="font-bold">
                    {i.quantity}x {i.itemName}
                  </p>
                  {i.modifiers && <p className="pl-3">** {i.modifiers}</p>}
                </div>
              ))}
            </div>
            <p>Guest: {kotOrder.customerName}</p>
            <p>Type: {kotOrder.fulfillmentType}</p>
            <div className="no-print mt-4 flex gap-2">
              <Button size="sm" onClick={() => window.print()} className="flex-1">
                Print Now
              </Button>
              <Button size="sm" variant="outline" onClick={() => setKotOrder(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
