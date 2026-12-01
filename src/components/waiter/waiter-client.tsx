"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  LayoutGrid,
  UtensilsCrossed,
  BellRing,
  Receipt,
  Plus,
  Minus,
  Send,
  Wifi,
  WifiOff,
  CheckCircle2,
  ArrowRightLeft,
  GitMerge,
  Sparkles,
  Trash2,
  Split,
  Download,
  RefreshCw,
} from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency } from "@/lib/format";
import { useLiveEvents } from "@/lib/hooks/use-live-events";

export interface WaiterTableDTO {
  id: string;
  code: string;
  zone: string;
  section: string | null;
  capacity: number;
  status: string;
  activeGuestCount: number | null;
  occupiedSince: string | null;
  assignedWaiterId: string | null;
  assignedWaiterName: string | null;
}

export interface WaiterMenuItemDTO {
  id: string;
  name: string;
  category: string;
  price: number;
  description: string | null;
  imageUrl: string | null;
  modifiers: string[];
}

export interface WaiterOrderDTO {
  id: string;
  orderNumber: string;
  channel: string;
  floorTableId: string | null;
  tableCodeSnapshot: string | null;
  waiterUserId: string | null;
  waiterName: string | null;
  customerName: string;
  status: string;
  subtotal: number;
  total: number;
  createdAt: string;
  items: Array<{
    id: string;
    itemName: string;
    quantity: number;
    unitPrice: number;
    modifiers: string | null;
    notes: string | null;
    itemStatus: string;
  }>;
}

interface OfflineDraft {
  id: string;
  clientIdempotencyKey: string;
  floorTableId: string;
  tableCode: string;
  guestCount: number;
  notes: string;
  discountPct: number;
  targetOrderId: string | null;
  items: Array<{
    menuItemId: string;
    itemName: string;
    quantity: number;
    unitPrice: number;
    modifiers?: string;
    notes?: string;
  }>;
  createdAt: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

function getTableBadgeTone(status: string): "emerald" | "amber" | "rose" | "slate" | "terracotta" {
  switch (status) {
    case "AVAILABLE":
    case "RELEASED":
      return "emerald";
    case "FOOD_READY":
      return "emerald";
    case "ORDER_PENDING":
    case "HELD":
    case "CONFIRMED":
      return "amber";
    case "BILL_REQUESTED":
      return "terracotta";
    case "CLEANING":
      return "slate";
    default:
      return "slate";
  }
}

function formatOccupancy(occupiedSince: string | null, nowMs: number | null) {
  if (!occupiedSince || !nowMs) return null;
  const mins = Math.max(1, Math.floor((nowMs - new Date(occupiedSince).getTime()) / 60000));
  return `${mins}m`;
}

function WaiterTabSync({
  onSync,
}: {
  onSync: (nextTab: "floor" | "pos" | "ready" | "bills", readyOnly: boolean) => void;
}) {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const filterParam = searchParams.get("filter");
  useEffect(() => {
    const id = setTimeout(() => {
      if (tabParam === "floor" || tabParam === "pos" || tabParam === "ready" || tabParam === "bills") {
        onSync(tabParam, filterParam === "ready");
      } else {
        onSync("floor", false);
      }
    }, 0);
    return () => clearTimeout(id);
  }, [tabParam, filterParam, onSync]);
  return null;
}

export function WaiterClient({
  tenantId,
  tenantName,
  currencySymbol,
  waiter,
  tables,
  menuItems,
  activeOrders,
}: {
  tenantId: string;
  tenantName: string;
  currencySymbol: string;
  waiter: {
    userId: string;
    name: string;
    section: string;
    maxDiscountPct: number;
    canMergeTables: boolean;
  };
  tables: WaiterTableDTO[];
  menuItems: WaiterMenuItemDTO[];
  activeOrders: WaiterOrderDTO[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"floor" | "pos" | "ready" | "bills">("floor");
  const [readyOnlyFilter, setReadyOnlyFilter] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string>(tables[0]?.id ?? "");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [searchMenu, setSearchMenu] = useState("");
  const [guestCount, setGuestCount] = useState<number>(4);
  const [discountPct, setDiscountPct] = useState<number>(0);
  const [orderNotes, setOrderNotes] = useState<string>("");
  const [appendToOrderId, setAppendToOrderId] = useState<string | null>(null);

  const [cart, setCart] = useState<
    Array<{
      key: string;
      menuItemId: string;
      itemName: string;
      unitPrice: number;
      quantity: number;
      modifiers?: string;
      notes?: string;
    }>
  >([]);

  const [online, setOnline] = useState(true);
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraft[]>([]);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);

  // Transfer / Merge modal state
  const [transferTargetId, setTransferTargetId] = useState<string>("");
  const [mergeTargetId, setMergeTargetId] = useState<string>("");
  const [splitSelections, setSplitSelections] = useState<Record<string, boolean>>({});
  const [cancelReasonByItem, setCancelReasonByItem] = useState<Record<string, string>>({});

  const draftStorageKey = `tableops_waiter_drafts_${tenantId}`;

  const handleLiveEvent = useCallback(() => {
    router.refresh();
  }, [router]);

  const { connected: sseConnected } = useLiveEvents(handleLiveEvent);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      setNowMs(Date.now());
      setOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
      try {
        const saved = localStorage.getItem(draftStorageKey);
        if (saved) setOfflineDrafts(JSON.parse(saved) as OfflineDraft[]);
      } catch {
        // ignore local storage issues
      }
    }, 0);
    const timer = setInterval(() => setNowMs(Date.now()), 30000);

    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onInstall);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    return () => {
      clearTimeout(initTimer);
      clearInterval(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onInstall);
    };
  }, [draftStorageKey]);

  function saveDrafts(next: OfflineDraft[]) {
    setOfflineDrafts(next);
    try {
      localStorage.setItem(draftStorageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  const selectedTable = tables.find((t) => t.id === selectedTableId) ?? tables[0];
  const tableOrders = useMemo(
    () => activeOrders.filter((o) => o.floorTableId === selectedTable?.id),
    [activeOrders, selectedTable?.id],
  );
  const categories = useMemo(
    () => ["ALL", ...Array.from(new Set(menuItems.map((m) => m.category)))],
    [menuItems],
  );
  const filteredMenu = useMemo(
    () =>
      menuItems.filter(
        (m) =>
          (selectedCategory === "ALL" || m.category === selectedCategory) &&
          m.name.toLowerCase().includes(searchMenu.toLowerCase()),
      ),
    [menuItems, selectedCategory, searchMenu],
  );

  const cartSubtotal = cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);
  const cartTotal = Math.max(0, cartSubtotal * (1 - discountPct / 100));
  const readyCount = activeOrders.filter((o) => o.status === "READY").length;
  const billRequestsCount = tables.filter((t) => t.status === "BILL_REQUESTED").length;

  function addItemToCart(item: WaiterMenuItemDTO, modifier?: string, itemNotes?: string) {
    const modKey = `${item.id}::${modifier ?? ""}::${itemNotes ?? ""}`;
    setCart((prev) => {
      const found = prev.find((c) => c.key === modKey);
      if (found) {
        return prev.map((c) => (c.key === modKey ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          key: modKey,
          menuItemId: item.id,
          itemName: item.name,
          unitPrice: item.price,
          quantity: 1,
          modifiers: modifier || undefined,
          notes: itemNotes || undefined,
        },
      ];
    });
  }

  function updateCartQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0),
    );
  }

  async function callWaiterApi(payload: Record<string, unknown>, successMsg?: string) {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/waiter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) {
        setToast(json.error ?? "Action failed");
        return false;
      }
      if (successMsg) setToast(successMsg);
      router.refresh();
      return true;
    } catch {
      setToast("Connection error. Check network status.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitPosOrder() {
    if (!selectedTable || cart.length === 0) return;
    const idempotencyKey =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    if (!online) {
      const draft: OfflineDraft = {
        id: idempotencyKey,
        clientIdempotencyKey: idempotencyKey,
        floorTableId: selectedTable.id,
        tableCode: selectedTable.code,
        guestCount,
        notes: orderNotes,
        discountPct,
        targetOrderId: appendToOrderId,
        items: cart.map((c) => ({
          menuItemId: c.menuItemId,
          itemName: c.itemName,
          quantity: c.quantity,
          unitPrice: c.unitPrice,
          modifiers: c.modifiers,
          notes: c.notes,
        })),
        createdAt: new Date().toISOString(),
      };
      saveDrafts([...offlineDrafts, draft]);
      setCart([]);
      setOrderNotes("");
      setToast(`Offline — Saved draft for Table ${selectedTable.code} (will sync safely without duplicates).`);
      return;
    }

    const payload = appendToOrderId
      ? {
          action: "ADD_ITEMS",
          orderId: appendToOrderId,
          items: cart.map((c) => ({
            menuItemId: c.menuItemId,
            itemName: c.itemName,
            quantity: c.quantity,
            unitPrice: c.unitPrice,
            modifiers: c.modifiers,
            notes: c.notes,
          })),
        }
      : {
          action: "SUBMIT_DINEIN_ORDER",
          floorTableId: selectedTable.id,
          guestCount,
          notes: orderNotes || undefined,
          discountPct,
          clientIdempotencyKey: idempotencyKey,
          items: cart.map((c) => ({
            menuItemId: c.menuItemId,
            itemName: c.itemName,
            quantity: c.quantity,
            unitPrice: c.unitPrice,
            modifiers: c.modifiers,
            notes: c.notes,
          })),
        };

    const ok = await callWaiterApi(
      payload,
      appendToOrderId
        ? `Added items to order on Table ${selectedTable.code}`
        : `Order fired to KDS for Table ${selectedTable.code}`,
    );
    if (ok) {
      setCart([]);
      setOrderNotes("");
      setDiscountPct(0);
      setAppendToOrderId(null);
      setTab("ready");
    }
  }

  async function syncOfflineDrafts() {
    if (!online || offlineDrafts.length === 0) return;
    setBusy(true);
    const remaining: OfflineDraft[] = [];
    for (const draft of offlineDrafts) {
      try {
        const res = await fetch("/api/waiter", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            draft.targetOrderId
              ? { action: "ADD_ITEMS", orderId: draft.targetOrderId, items: draft.items }
              : {
                  action: "SUBMIT_DINEIN_ORDER",
                  floorTableId: draft.floorTableId,
                  guestCount: draft.guestCount,
                  notes: draft.notes || undefined,
                  discountPct: draft.discountPct,
                  clientIdempotencyKey: draft.clientIdempotencyKey,
                  items: draft.items,
                },
          ),
        });
        const json = (await res.json()) as { ok: boolean };
        if (!json.ok) remaining.push(draft);
      } catch {
        remaining.push(draft);
      }
    }
    saveDrafts(remaining);
    setBusy(false);
    setToast(remaining.length === 0 ? "All offline drafts synced cleanly." : `${remaining.length} drafts still pending.`);
    router.refresh();
  }

  const syncWaiterTab = useCallback((nextTab: "floor" | "pos" | "ready" | "bills", readyOnly: boolean) => {
    setTab(nextTab);
    setReadyOnlyFilter(readyOnly);
  }, []);

  const displayedReadyOrders = readyOnlyFilter
    ? activeOrders.filter((o) => o.status === "READY" || o.items.some((i) => i.itemStatus === "READY"))
    : activeOrders;

  return (
  <div className="mx-auto max-w-4xl space-y-4 overflow-x-hidden pb-24">
    <Suspense fallback={null}>
      <WaiterTabSync onSync={syncWaiterTab} />
    </Suspense>
    {/* Waiter Status Strip */}
    <Card className="p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
            {tenantName} · Waiter POS
          </p>
          <p className="text-xs text-[#57534E]">
            {waiter.name} · Section: {waiter.section}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={online && sseConnected ? "emerald" : online ? "amber" : "rose"}>
            {online ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {!online ? "Offline Mode" : sseConnected ? "Live Sync" : "Connected"}
          </StatusBadge>
          {installPrompt && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => installPrompt.prompt().catch(() => undefined)}
            >
              <Download className="h-3.5 w-3.5" /> Install App
            </Button>
          )}
        </div>
      </div>

      {offlineDrafts.length > 0 && (
        <div className="mt-3 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>{offlineDrafts.length} offline order draft(s) waiting to sync</span>
          <Button size="sm" variant="primary" disabled={!online || busy} onClick={syncOfflineDrafts}>
            <RefreshCw className="h-3.5 w-3.5" /> Sync Drafts
          </Button>
        </div>
      )}

      {toast && (
        <div className="mt-2.5 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-medium text-[#C2410C]">
          {toast}
        </div>
      )}
    </Card>

    {/* TAB 1: FLOOR GRID */}
    {tab === "floor" && (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
          {tables.map((t) => {
            const ordersForTable = activeOrders.filter((o) => o.floorTableId === t.id);
            const tableTotal = ordersForTable.reduce((s, o) => s + o.total, 0);
            const isSelected = selectedTable?.id === t.id;
            const isReady = ordersForTable.some((o) => o.status === "READY") || t.status === "FOOD_READY";
            const occDuration = formatOccupancy(t.occupiedSince, nowMs);

            return (
              <button
                key={t.id}
                onClick={() => setSelectedTableId(t.id)}
                className={`min-h-[112px] rounded-xl border p-3.5 text-left transition-all cursor-pointer ${isSelected
                  ? "border-2 border-[#C2410C] bg-orange-50/40 shadow-xs"
                  : isReady
                    ? "border-2 border-emerald-500 bg-emerald-50/40"
                    : "border-[#E7E5E4] bg-white hover:border-stone-300"
                  }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-lg font-bold text-[#1C1917]">{t.code}</span>
                  <span className="font-mono text-xs text-[#57534E]">
                    {t.activeGuestCount ?? t.capacity}p
                  </span>
                </div>
                <StatusBadge tone={getTableBadgeTone(isReady ? "FOOD_READY" : t.status)} className="mt-1.5">
                  {isReady ? "FOOD READY" : t.status.replace("_", " ")}
                </StatusBadge>
                <div className="mt-2 flex items-center justify-between text-[11px] text-[#57534E]">
                  <span className="truncate">{t.assignedWaiterName ?? t.zone}</span>
                  {occDuration && <span className="font-mono">{occDuration}</span>}
                </div>
                {tableTotal > 0 && (
                  <p className="mt-1 font-mono text-xs font-semibold text-[#047857]">
                    {formatCurrency(tableTotal, currencySymbol)}
                  </p>
                )}
              </button>
            );
          })}
        </div>

        {selectedTable && (
          <Card className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">
                  Table {selectedTable.code} · {selectedTable.zone} ({selectedTable.capacity} seats)
                </h2>
                <p className="text-xs text-[#57534E]">
                  Waiter: {selectedTable.assignedWaiterName ?? "Unassigned"} · Active Orders: {tableOrders.length}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="md"
                  variant="primary"
                  onClick={() => {
                    setAppendToOrderId(tableOrders[0]?.id ?? null);
                    setTab("pos");
                  }}
                >
                  <UtensilsCrossed className="h-4 w-4" />
                  {tableOrders.length > 0 ? "Add Items" : "Take Order"}
                </Button>
                <Button
                  size="md"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    callWaiterApi(
                      { action: "CLAIM_TABLE", floorTableId: selectedTable.id, guestCount },
                      `Claimed Table ${selectedTable.code}`,
                    )
                  }
                >
                  Claim Table
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Button
                variant="emerald"
                disabled={busy}
                onClick={() =>
                  callWaiterApi(
                    { action: "REQUEST_BILL", floorTableId: selectedTable.id },
                    `Bill requested for Table ${selectedTable.code}`,
                  )
                }
              >
                <Receipt className="h-4 w-4" /> Request Bill
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  callWaiterApi(
                    { action: "MARK_CLEANED", floorTableId: selectedTable.id },
                    `Table ${selectedTable.code} marked clean & available`,
                  )
                }
              >
                <Sparkles className="h-4 w-4" /> Mark Cleaned
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  callWaiterApi(
                    {
                      action: "REQUEST_ASSISTANCE",
                      floorTableId: selectedTable.id,
                      message: `Guest assistance needed at ${selectedTable.code}`,
                    },
                    "Assistance alert sent to Host/Manager",
                  )
                }
              >
                <BellRing className="h-4 w-4" /> Ping Assistance
              </Button>
            </div>

            {/* Transfer & Merge Controls */}
            <div className="grid grid-cols-1 gap-3 border-t border-[#E7E5E4] pt-3 sm:grid-cols-2">
              <div className="flex gap-2">
                <select
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  className="h-10 flex-1 rounded-lg border border-[#E7E5E4] px-2 text-xs"
                >
                  <option value="">Transfer to free table...</option>
                  {tables
                    .filter((t) => t.id !== selectedTable.id && (t.status === "AVAILABLE" || t.status === "RELEASED"))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        Table {t.code} ({t.capacity}p)
                      </option>
                    ))}
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!transferTargetId || busy}
                  onClick={() =>
                    callWaiterApi(
                      {
                        action: "TRANSFER_TABLE",
                        fromTableId: selectedTable.id,
                        toTableId: transferTargetId,
                      },
                      `Transferred Table ${selectedTable.code}`,
                    )
                  }
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" /> Transfer
                </Button>
              </div>

              {waiter.canMergeTables && (
                <div className="flex gap-2">
                  <select
                    value={mergeTargetId}
                    onChange={(e) => setMergeTargetId(e.target.value)}
                    className="h-10 flex-1 rounded-lg border border-[#E7E5E4] px-2 text-xs"
                  >
                    <option value="">Merge secondary table...</option>
                    {tables
                      .filter((t) => t.id !== selectedTable.id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          Table {t.code} ({t.status})
                        </option>
                      ))}
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!mergeTargetId || busy}
                    onClick={() =>
                      callWaiterApi(
                        {
                          action: "MERGE_TABLES",
                          primaryTableId: selectedTable.id,
                          secondaryTableId: mergeTargetId,
                        },
                        `Merged table into ${selectedTable.code}`,
                      )
                    }
                  >
                    <GitMerge className="h-3.5 w-3.5" /> Merge
                  </Button>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    )}

    {/* TAB 2: ORDER POS */}
    {tab === "pos" && (
      <div className="space-y-4">
        <Card className="p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <select
                value={selectedTable?.id ?? ""}
                onChange={(e) => {
                  setSelectedTableId(e.target.value);
                  setAppendToOrderId(null);
                }}
                className="h-10 rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm font-semibold"
              >
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    Table {t.code} ({t.capacity}p)
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={20}
                value={guestCount}
                onChange={(e) => setGuestCount(Number(e.target.value))}
                aria-label="Guests"
                className="h-10 w-16 rounded-lg border border-[#E7E5E4] px-2 text-center font-mono text-sm"
              />
              <span className="text-xs text-[#57534E]">guests</span>
            </div>

            {tableOrders.length > 0 && (
              <select
                value={appendToOrderId ?? ""}
                onChange={(e) => setAppendToOrderId(e.target.value || null)}
                className="h-10 rounded-lg border border-[#E7E5E4] px-2.5 text-xs"
              >
                <option value="">New Order Ticket</option>
                {tableOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    Add to {o.orderNumber} ({o.status})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[38px] rounded-full px-3.5 text-xs font-medium cursor-pointer ${selectedCategory === cat
                  ? "bg-[#1C1917] text-white"
                  : "border border-[#E7E5E4] bg-white text-[#57534E]"
                  }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <input
            value={searchMenu}
            onChange={(e) => setSearchMenu(e.target.value)}
            placeholder="Quick filter dish..."
            className="mt-3 h-10 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
          />
        </Card>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {filteredMenu.map((item) => (
            <Card key={item.id} className="flex flex-col justify-between p-3.5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[#1C1917]">{item.name}</p>
                    <p className="text-[11px] text-[#57534E]">{item.category}</p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#047857]">
                    {formatCurrency(item.price, currencySymbol)}
                  </span>
                </div>
                {item.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-[#57534E]">{item.description}</p>
                )}
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <Button
                  size="md"
                  className="flex-1 min-h-[42px]"
                  onClick={() => addItemToCart(item, item.modifiers[0])}
                >
                  <Plus className="h-4 w-4" /> Add
                </Button>
                {item.modifiers.slice(0, 2).map((mod) => (
                  <Button
                    key={mod}
                    size="sm"
                    variant="outline"
                    className="min-h-[42px]"
                    onClick={() => addItemToCart(item, mod)}
                  >
                    + {mod}
                  </Button>
                ))}
              </div>
            </Card>
          ))}
        </div>

        {cart.length > 0 && (
          <Card className="sticky bottom-20 z-20 border-2 border-[#C2410C] p-4 shadow-lg">
            <div className="space-y-2">
              {cart.map((c) => (
                <div key={c.key} className="flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {c.itemName} {c.modifiers ? `(${c.modifiers})` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => updateCartQty(c.key, -1)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E7E5E4] cursor-pointer"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-6 text-center font-mono font-bold">{c.quantity}</span>
                    <button
                      onClick={() => updateCartQty(c.key, 1)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E7E5E4] cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                  <span className="w-20 text-right font-mono text-xs font-semibold">
                    {formatCurrency(c.unitPrice * c.quantity, currencySymbol)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Special instructions (e.g. Less spicy, Extra gravy)"
                className="h-10 rounded-lg border border-[#E7E5E4] px-3 text-xs"
              />
              {waiter.maxDiscountPct > 0 && !appendToOrderId && (
                <div className="flex items-center gap-2 text-xs">
                  <span>Discount % (max {waiter.maxDiscountPct}%):</span>
                  <input
                    type="number"
                    min={0}
                    max={waiter.maxDiscountPct}
                    value={discountPct}
                    onChange={(e) => setDiscountPct(Number(e.target.value))}
                    className="h-10 w-20 rounded-lg border border-[#E7E5E4] px-2 font-mono"
                  />
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#57534E]">Total ({cart.reduce((s, c) => s + c.quantity, 0)} items)</p>
                <p className="font-mono text-lg font-bold text-[#1C1917]">
                  {formatCurrency(cartTotal, currencySymbol)}
                </p>
              </div>
              <Button
                size="md"
                disabled={busy || !selectedTable}
                className="min-h-[46px] px-5"
                onClick={submitPosOrder}
              >
                <Send className="h-4 w-4" />
                {!online ? "Save Offline Draft" : appendToOrderId ? "Add to Order" : "Fire to Kitchen"}
              </Button>
            </div>
          </Card>
        )}
      </div>
    )}

    {/* TAB 3: READY & PREP TRACKING */}
    {tab === "ready" && (
      <div className="space-y-3">
        {displayedReadyOrders.length === 0 ? (
          <Card className="p-8 text-center text-xs text-[#57534E]">
            {readyOnlyFilter ? "No dishes marked Ready to Serve right now." : "No active dine-in orders."}
          </Card>
        ) : (
          displayedReadyOrders.map((order) => (
            <Card key={order.id} className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold">
                    <span className="font-mono">{order.orderNumber}</span> ·{" "}
                    {order.tableCodeSnapshot ? `Table ${order.tableCodeSnapshot}` : order.customerName}
                  </p>
                  <p className="text-xs text-[#57534E]">
                    {order.channel} · {formatCurrency(order.total, currencySymbol)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge
                    tone={
                      order.status === "READY"
                        ? "emerald"
                        : order.status === "SERVED"
                          ? "slate"
                          : "amber"
                    }
                  >
                    {order.status}
                  </StatusBadge>
                  {order.status === "READY" && (
                    <Button
                      size="sm"
                      variant="emerald"
                      disabled={busy}
                      onClick={() =>
                        callWaiterApi(
                          { action: "MARK_SERVED", orderId: order.id },
                          `Order ${order.orderNumber} marked SERVED`,
                        )
                      }
                    >
                      <CheckCircle2 className="h-4 w-4" /> Mark Served
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                {order.items.map((item) => (
                  <div
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${item.itemStatus === "CANCELLED"
                      ? "border-rose-200 bg-rose-50 line-through opacity-70"
                      : "border-[#E7E5E4] bg-[#FAFAF9]"
                      }`}
                  >
                    <div className="flex items-center gap-2">
                      {item.itemStatus !== "CANCELLED" && order.items.filter((i) => i.itemStatus !== "CANCELLED").length > 1 && (
                        <input
                          type="checkbox"
                          checked={Boolean(splitSelections[item.id])}
                          onChange={(e) =>
                            setSplitSelections((prev) => ({ ...prev, [item.id]: e.target.checked }))
                          }
                          aria-label={`Select ${item.itemName} to split`}
                        />
                      )}
                      <span className="font-mono font-bold text-[#C2410C]">{item.quantity}×</span>
                      <span className="font-medium">{item.itemName}</span>
                      {item.modifiers && <span className="text-[#57534E]">({item.modifiers})</span>}
                      <StatusBadge tone={item.itemStatus === "READY" ? "emerald" : "slate"}>
                        {item.itemStatus}
                      </StatusBadge>
                    </div>

                    {item.itemStatus !== "CANCELLED" && (
                      <div className="flex items-center gap-1.5">
                        <input
                          placeholder="Cancel reason"
                          value={cancelReasonByItem[item.id] ?? ""}
                          onChange={(e) =>
                            setCancelReasonByItem((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          className="h-7 w-28 rounded border border-[#E7E5E4] px-2 text-[11px]"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy || (cancelReasonByItem[item.id]?.trim().length ?? 0) < 2}
                          onClick={() =>
                            callWaiterApi(
                              {
                                action: "CANCEL_ITEM",
                                orderId: order.id,
                                orderItemId: item.id,
                                reason: cancelReasonByItem[item.id]!.trim(),
                              },
                              `Cancelled ${item.itemName}`,
                            )
                          }
                        >
                          <Trash2 className="h-3 w-3" /> Void
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {order.items.some((i) => splitSelections[i.id]) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    const itemIds = order.items.filter((i) => splitSelections[i.id]).map((i) => i.id);
                    callWaiterApi(
                      { action: "SPLIT_ITEMS", sourceOrderId: order.id, itemIds },
                      "Split selected items into a new check",
                    );
                  }}
                >
                  <Split className="h-3.5 w-3.5" /> Split Selected Items to New Check
                </Button>
              )}
            </Card>
          ))
        )}
      </div>
    )}

    {/* TAB 4: BILL REQUESTS */}
    {tab === "bills" && (
      <div className="space-y-3">
        {tables
          .filter((t) => activeOrders.some((o) => o.floorTableId === t.id) || t.status === "BILL_REQUESTED")
          .map((t) => {
            const ordersForTable = activeOrders.filter((o) => o.floorTableId === t.id);
            const total = ordersForTable.reduce((s, o) => s + o.total, 0);
            return (
              <Card key={t.id} className="flex items-center justify-between p-4">
                <div>
                  <p className="text-sm font-semibold">
                    Table {t.code} ·{" "}
                    <span className="font-mono text-[#047857]">
                      {formatCurrency(total, currencySymbol)}
                    </span>
                  </p>
                  <p className="text-xs text-[#57534E]">
                    {ordersForTable.map((o) => o.orderNumber).join(", ")} · {t.status}
                  </p>
                </div>
                <Button
                  variant={t.status === "BILL_REQUESTED" ? "outline" : "primary"}
                  disabled={busy || t.status === "BILL_REQUESTED"}
                  onClick={() =>
                    callWaiterApi(
                      { action: "REQUEST_BILL", floorTableId: t.id },
                      `Bill requested for Table ${t.code}`,
                    )
                  }
                >
                  {t.status === "BILL_REQUESTED" ? "Bill Pending" : "Request Bill"}
                </Button>
              </Card>
            );
          })}
      </div>
    )}

    {/* Fixed Android-Friendly Bottom Nav */}
    <nav className="no-print fixed bottom-0 left-0 right-0 z-40 border-t border-[#E7E5E4] bg-white/95 px-2 py-1.5 backdrop-blur-xs md:left-64 dark:border-stone-800 dark:bg-stone-900/95">
      <div className="mx-auto grid max-w-4xl grid-cols-4 gap-1">
        {(
          [
            ["floor", "Floor", LayoutGrid, null],
            ["pos", "Order POS", UtensilsCrossed, cart.length || null],
            ["ready", "Ready", BellRing, readyCount || null],
            ["bills", "Bills", Receipt, billRequestsCount || null],
          ] as Array<
            [typeof tab, string, React.ComponentType<{ className?: string }>, number | null]
          >
        ).map(([id, label, Icon, badge]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`relative flex min-h-[48px] flex-col items-center justify-center rounded-lg text-[11px] font-medium cursor-pointer ${tab === id ? "bg-orange-50 text-[#C2410C] font-semibold" : "text-[#57534E]"
              }`}
          >
            <Icon className="h-4 w-4" />
            <span className="mt-0.5">{label}</span>
            {badge !== null && badge > 0 && (
              <span className="absolute right-3 top-1 rounded-full bg-[#C2410C] px-1.5 font-mono text-[10px] font-bold text-white">
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>
    </nav>
  </div>
);
}
