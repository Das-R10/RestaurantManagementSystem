"use client";

import React, { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  MapPin,
  ShoppingBag,
  Plus,
  Minus,
  CheckCircle2,
  ArrowRight,
  QrCode,
  AlertTriangle,
  Clock,
  CreditCard,
} from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency } from "@/lib/format";

interface TrackedOrderDTO {
  orderNumber: string;
  status: string;
  fulfillmentType: string;
  tableCodeSnapshot: string | null;
  total: number;
  items: Array<{ id: string; itemName: string; quantity: number; modifiers: string | null; itemStatus: string }>;
}

export function StorefrontClient({
  tenant,
  verifiedTable,
  qrSig,
  qrWarning,
  menuItems,
}: {
  tenant: {
    name: string;
    slug: string;
    address: string;
    mapsUrl: string;
    currencySymbol: string;
    logoUrl: string | null;
    brandColor: string | null;
    requireQrOrderApproval: boolean;
  };
  verifiedTable: { id: string; code: string; zone: string } | null;
  qrSig: string | null;
  qrWarning: string | null;
  menuItems: Array<{
    id: string;
    name: string;
    category: string;
    price: number;
    description: string | null;
    imageUrl: string | null;
    modifiers: string[];
  }>;
}) {
  const [cart, setCart] = useState<
    Array<{ menuItemId: string; name: string; price: number; quantity: number; modifiers?: string; notes?: string }>
  >([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [fulfillmentType, setFulfillmentType] = useState<"DINE_IN" | "PICKUP" | "DELIVERY">(
    verifiedTable ? "DINE_IN" : "PICKUP",
  );
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [payNowMethod, setPayNowMethod] = useState<"PAY_AT_COUNTER" | "UPI_SANDBOX" | "CARD_SANDBOX">(
    "PAY_AT_COUNTER",
  );
  const [submitting, setSubmitting] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<{ orderNumber: string; total: number; status: string } | null>(
    null,
  );
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrderDTO | null>(null);
  const [lookupNumber, setLookupNumber] = useState("");
  const [error, setError] = useState<string | null>(null);

  const categories = useMemo(
    () => ["ALL", ...Array.from(new Set(menuItems.map((m) => m.category)))],
    [menuItems],
  );
  const visibleItems = useMemo(
    () => menuItems.filter((m) => selectedCategory === "ALL" || m.category === selectedCategory),
    [menuItems, selectedCategory],
  );

  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  // Live poll tracking status when an order is active
  useEffect(() => {
    const targetNum = placedOrder?.orderNumber;
    if (!targetNum) return;

    let active = true;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/storefront/${tenant.slug}/track?orderNumber=${encodeURIComponent(targetNum)}`,
        );
        const json = (await res.json()) as { ok: boolean; data?: { order: TrackedOrderDTO } };
        if (active && json.ok && json.data?.order) {
          setTrackedOrder(json.data.order);
        }
      } catch {
        // ignore network hiccup
      }
    };
    poll();
    const timer = setInterval(poll, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [placedOrder?.orderNumber, tenant.slug]);

  function addToCart(item: (typeof menuItems)[number], modifier?: string) {
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItemId === item.id && c.modifiers === modifier);
      if (existing) {
        return prev.map((c) =>
          c.menuItemId === item.id && c.modifiers === modifier
            ? { ...c, quantity: c.quantity + 1 }
            : c,
        );
      }
      return [
        ...prev,
        {
          menuItemId: item.id,
          name: item.name,
          price: item.price,
          quantity: 1,
          modifiers: modifier ?? item.modifiers[0],
        },
      ];
    });
  }

  function updateQty(index: number, delta: number) {
    setCart((prev) =>
      prev
        .map((c, idx) => (idx === index ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0),
    );
  }

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) return;
    setSubmitting(true);
    setError(null);
    const idempotencyKey =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `qr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const res = await fetch(`/api/storefront/${tenant.slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerPhone,
          fulfillmentType,
          deliveryAddress: fulfillmentType === "DELIVERY" ? deliveryAddress : undefined,
          notes: notes || undefined,
          tableCode: verifiedTable?.code,
          qrSig: qrSig ?? undefined,
          payNowMethod,
          clientIdempotencyKey: idempotencyKey,
          items: cart.map((c) => ({
            menuItemId: c.menuItemId,
            quantity: c.quantity,
            modifiers: c.modifiers,
          })),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: { orderNumber: string; total: number; status: string };
      };
      if (!json.ok || !json.data) {
        setError(json.error ?? "Failed to place order");
        return;
      }
      setPlacedOrder(json.data);
      setCart([]);
      setNotes("");
    } finally {
      setSubmitting(false);
    }
  }

  async function trackExistingOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!lookupNumber.trim()) return;
    setError(null);
    const res = await fetch(
      `/api/storefront/${tenant.slug}/track?orderNumber=${encodeURIComponent(lookupNumber.trim())}`,
    );
    const json = (await res.json()) as { ok: boolean; error?: string; data?: { order: TrackedOrderDTO } };
    if (!json.ok || !json.data) {
      setError(json.error ?? "Order not found");
      return;
    }
    setPlacedOrder({
      orderNumber: json.data.order.orderNumber,
      total: json.data.order.total,
      status: json.data.order.status,
    });
    setTrackedOrder(json.data.order);
  }

  return (
    <div className="min-h-screen bg-[#FAFAF9] text-[#1C1917] dark:bg-[#111110] dark:text-stone-100">
      <header className="border-b border-[#E7E5E4] bg-white px-4 py-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl text-sm font-bold text-white"
              style={{ backgroundColor: tenant.brandColor || "#C2410C" }}
            >
              {tenant.name.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold">{tenant.name}</h1>
                {verifiedTable ? (
                  <StatusBadge tone="emerald">
                    <QrCode className="h-3 w-3" /> Table {verifiedTable.code} Verified ({verifiedTable.zone})
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="terracotta">Direct Ordering</StatusBadge>
                )}
              </div>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#57534E]">
                <MapPin className="h-3.5 w-3.5 text-[#C2410C]" />
                {tenant.address}
              </p>
            </div>
          </div>

          <a
            href={tenant.mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-[#C2410C] hover:underline"
          >
            Directions ↗
          </a>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          {qrWarning && (
            <Card className="border-rose-300 bg-rose-50 p-4 text-xs text-rose-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 text-rose-600" /> Table QR Warning: {qrWarning}
              </div>
              <p className="mt-1">Dine-in ordering is disabled without a valid table signature; you may still order Pickup or Delivery.</p>
            </Card>
          )}

          {placedOrder && (
            <Card className="border-emerald-300 bg-emerald-50 p-5 text-emerald-950 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#047857]" />
                  <div>
                    <p className="font-semibold">
                      Order <span className="font-mono">{placedOrder.orderNumber}</span> confirmed!
                    </p>
                    <p className="mt-0.5 text-xs">
                      {trackedOrder?.status === "PENDING_APPROVAL"
                        ? "Waiting for staff confirmation before kitchen prep begins."
                        : `Live Status: ${trackedOrder?.status ?? placedOrder.status} · Total ${formatCurrency(placedOrder.total, tenant.currencySymbol)}`}
                    </p>
                  </div>
                </div>
                <StatusBadge tone="emerald">{trackedOrder?.status ?? placedOrder.status}</StatusBadge>
              </div>
              {trackedOrder && (
                <div className="rounded-lg border border-emerald-200 bg-white/80 p-3 text-xs space-y-1">
                  {trackedOrder.items.map((it) => (
                    <div key={it.id} className="flex items-center justify-between">
                      <span>
                        {it.quantity}× {it.itemName} {it.modifiers ? `(${it.modifiers})` : ""}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#047857]">
                        {it.itemStatus}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* Category Selector */}
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
                  selectedCategory === cat
                    ? "bg-[#1C1917] text-white"
                    : "border border-[#E7E5E4] bg-white text-[#57534E]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visibleItems.map((item) => (
              <Card key={item.id} className="flex flex-col justify-between p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold">{item.name}</h3>
                    <span className="font-mono text-sm font-semibold text-[#047857]">
                      {formatCurrency(item.price, tenant.currencySymbol)}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#57534E]">{item.category}</p>
                  {item.description && (
                    <p className="mt-1.5 text-xs text-[#57534E]">{item.description}</p>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Button size="sm" className="flex-1" onClick={() => addToCart(item)}>
                    <Plus className="h-3.5 w-3.5" /> Add
                  </Button>
                  {item.modifiers.slice(0, 2).map((mod) => (
                    <Button
                      key={mod}
                      size="sm"
                      variant="outline"
                      onClick={() => addToCart(item, mod)}
                    >
                      {mod}
                    </Button>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-5">
          <Card className="sticky top-6 p-5 space-y-4">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <ShoppingBag className="h-4 w-4 text-[#C2410C]" /> Your Order
              {verifiedTable && <StatusBadge tone="emerald">Table {verifiedTable.code}</StatusBadge>}
            </h2>

            {cart.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#57534E]">
                Tap + Add on dishes to start ordering.
              </p>
            ) : (
              <div className="space-y-2.5">
                {cart.map((c, idx) => (
                  <div key={`${c.menuItemId}-${idx}`} className="flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium">{c.name}</p>
                      {c.modifiers && <p className="text-[11px] text-[#57534E]">{c.modifiers}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => updateQty(idx, -1)}
                        className="rounded border border-[#E7E5E4] p-1 cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="font-mono font-semibold">{c.quantity}</span>
                      <button
                        onClick={() => updateQty(idx, 1)}
                        className="rounded border border-[#E7E5E4] p-1 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <span className="w-16 text-right font-mono font-semibold">
                        {formatCurrency(c.price * c.quantity, tenant.currencySymbol)}
                      </span>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between border-t border-[#E7E5E4] pt-2 text-sm font-semibold">
                  <span>Subtotal</span>
                  <span className="font-mono">{formatCurrency(total, tenant.currencySymbol)}</span>
                </div>
              </div>
            )}

            <form onSubmit={placeOrder} className="space-y-3 border-t border-[#E7E5E4] pt-4">
              <div className="grid grid-cols-3 gap-1.5">
                {verifiedTable && (
                  <button
                    type="button"
                    onClick={() => setFulfillmentType("DINE_IN")}
                    className={`rounded-lg border py-2 text-xs font-medium cursor-pointer ${
                      fulfillmentType === "DINE_IN"
                        ? "border-[#047857] bg-emerald-50 text-[#047857]"
                        : "border-[#E7E5E4]"
                    }`}
                  >
                    Dine-In ({verifiedTable.code})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFulfillmentType("PICKUP")}
                  className={`rounded-lg border py-2 text-xs font-medium cursor-pointer ${
                    fulfillmentType === "PICKUP"
                      ? "border-[#C2410C] bg-orange-50 text-[#C2410C]"
                      : "border-[#E7E5E4]"
                  }`}
                >
                  Pickup
                </button>
                <button
                  type="button"
                  onClick={() => setFulfillmentType("DELIVERY")}
                  className={`rounded-lg border py-2 text-xs font-medium cursor-pointer ${
                    fulfillmentType === "DELIVERY"
                      ? "border-[#C2410C] bg-orange-50 text-[#C2410C]"
                      : "border-[#E7E5E4]"
                  }`}
                >
                  Delivery
                </button>
              </div>

              <input
                required
                placeholder="Your Name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
              />
              <input
                required
                placeholder="Phone (WhatsApp updates)"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
              />
              {fulfillmentType === "DELIVERY" && (
                <input
                  required
                  placeholder="Delivery address"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
              )}
              <input
                placeholder="Special requests (less spice, allergies)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs"
              />

              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-[#57534E]">
                  <CreditCard className="h-3 w-3" /> Payment Option
                </label>
                <select
                  value={payNowMethod}
                  onChange={(e) => setPayNowMethod(e.target.value as typeof payNowMethod)}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-2 text-xs"
                >
                  <option value="PAY_AT_COUNTER">Pay at Table / Counter</option>
                  <option value="UPI_SANDBOX">UPI Instant (Sandbox)</option>
                  <option value="CARD_SANDBOX">Card Checkout (Sandbox)</option>
                </select>
              </div>

              {error && <p className="text-xs text-rose-600">{error}</p>}

              <Button type="submit" disabled={submitting || cart.length === 0} className="w-full">
                {submitting ? "Placing Order..." : `Place Order · ${formatCurrency(total, tenant.currencySymbol)}`}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            {/* Existing Order Status Lookup */}
            <form onSubmit={trackExistingOrder} className="border-t border-[#E7E5E4] pt-3 space-y-2">
              <p className="flex items-center gap-1 text-[11px] font-medium text-[#57534E]">
                <Clock className="h-3 w-3" /> Track an existing order
              </p>
              <div className="flex gap-2">
                <input
                  placeholder="#1042"
                  value={lookupNumber}
                  onChange={(e) => setLookupNumber(e.target.value)}
                  className="h-8 flex-1 rounded-lg border border-[#E7E5E4] px-2 font-mono text-xs"
                />
                <Button type="submit" size="sm" variant="outline">
                  Track
                </Button>
              </div>
            </form>
          </Card>
        </div>
      </main>

      <footer className="border-t border-[#E7E5E4] bg-white/80 py-4 text-center text-xs text-[#57534E] dark:border-stone-800 dark:bg-stone-900/60">
        <span className="inline-flex items-center gap-1.5">
          <Image
            src="/branding/rms-icon.png"
            alt="RMS"
            width={18}
            height={18}
            className="h-4.5 w-4.5 rounded-sm object-contain"
          />
          <span>Powered by</span>
          <strong className="font-semibold text-[#29211D] dark:text-stone-200">RMS</strong>
          <span>— Restaurant Management System</span>
        </span>
      </footer>
    </div>
  );
}
