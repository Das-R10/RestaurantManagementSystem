"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Printer,
  AlertTriangle,
  RotateCcw,
  Settings2,
  Flame,
  Wifi,
  Play,
} from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { useLiveEvents } from "@/lib/hooks/use-live-events";

interface KdsTicketDTO {
  id: string;
  orderId: string;
  ticketNumber: string;
  stationId: string;
  stationCode: string;
  stationName: string;
  status: string;
  priority: string;
  isDelayed: boolean;
  printCount: number;
  createdAt: string;
  orderNumber: string;
  channel: string;
  fulfillmentType: string;
  tableCode: string | null;
  guestCount: number | null;
  waiterName: string | null;
  orderNotes: string | null;
  items: Array<{
    id: string;
    itemName: string;
    quantity: number;
    modifiers: string | null;
    notes: string | null;
    status: string;
  }>;
}

function KdsViewSync({
  firstStationId,
  onSync,
}: {
  firstStationId: string;
  onSync: (mode: "ACTIVE" | "READY_HISTORY", station: string) => void;
}) {
  const searchParams = useSearchParams();
  const view = searchParams.get("view");
  useEffect(() => {
    const id = setTimeout(() => {
      if (view === "completed") {
        onSync("READY_HISTORY", "ALL");
      } else if (view === "station") {
        onSync("ACTIVE", firstStationId);
      } else if (view === "active") {
        onSync("ACTIVE", "ALL");
      } else {
        onSync("ACTIVE", "ALL");
      }
    }, 0);
    return () => clearTimeout(id);
  }, [view, firstStationId, onSync]);
  return null;
}

export function KdsClient({
  tenantName,
  userName,
  role,
  printerType,
  canReopen,
  canConfigureStations,
  stations,
  menuItems,
  tickets,
}: {
  tenantName: string;
  userName: string;
  role: string;
  printerType: string;
  canReopen: boolean;
  canConfigureStations: boolean;
  stations: Array<{ id: string; code: string; name: string; printerName: string | null }>;
  menuItems: Array<{ id: string; name: string; category: string; stationIds: string[] }>;
  tickets: KdsTicketDTO[];
}) {
  const router = useRouter();
  const [selectedStation, setSelectedStation] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"ACTIVE" | "READY_HISTORY">("ACTIVE");
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [printableKot, setPrintableKot] = useState<string | null>(null);
  const [stationConfigOpen, setStationConfigOpen] = useState(false);

  const onLiveEvent = useCallback(() => {
    router.refresh();
  }, [router]);

  const { connected: sseConnected } = useLiveEvents(onLiveEvent);

  useEffect(() => {
    const initTimer = setTimeout(() => setNowMs(Date.now()), 0);
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(id);
    };
  }, []);

  const visibleTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (selectedStation !== "ALL" && t.stationId !== selectedStation) return false;
      if (viewMode === "ACTIVE") {
        return t.status === "PENDING" || t.status === "PREPARING";
      }
      return t.status === "READY" || t.status === "SERVED";
    });
  }, [tickets, selectedStation, viewMode]);

  function formatElapsed(createdAt: string) {
    if (nowMs === null) return "00:00";
    const diffSec = Math.max(0, Math.floor((nowMs - new Date(createdAt).getTime()) / 1000));
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function isOver12Mins(createdAt: string) {
    if (nowMs === null) return false;
    return nowMs - new Date(createdAt).getTime() > 12 * 60_000;
  }

  async function setItemStatus(ticketItemId: string, status: "PENDING" | "PREPARING" | "READY" | "SERVED") {
    setBusyId(ticketItemId);
    try {
      await fetch("/api/kds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SET_ITEM_STATUS", ticketItemId, status }),
      });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function ticketAction(kitchenTicketId: string, ticketAction: "START" | "BUMP" | "REOPEN" | "FLAG_DELAY") {
    setBusyId(kitchenTicketId);
    setToast(null);
    try {
      const res = await fetch("/api/kds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "TICKET_ACTION", kitchenTicketId, ticketAction }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok && json.error) setToast(json.error);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function printTicketKot(kitchenTicketId: string, forceReprint = false) {
    setBusyId(kitchenTicketId);
    setToast(null);
    try {
      const res = await fetch("/api/kds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "PRINT_KOT", kitchenTicketId, forceReprint }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        code?: string;
        error?: string;
        data?: { kotText: string; printResult?: { note: string } };
      };
      if (!json.ok) {
        if (json.code === "DUPLICATE_PRINT_PREVENTED") {
          setToast(`${json.error} Click Reprint below if intentional.`);
        } else {
          setToast(json.error ?? "Print failed");
        }
        return;
      }
      if (json.data?.kotText) {
        setPrintableKot(json.data.kotText);
        setToast(json.data.printResult?.note ?? "KOT generated");
        setTimeout(() => window.print(), 150);
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function toggleMenuStation(menuItemId: string, stationId: string, currentIds: string[]) {
    const nextIds = currentIds.includes(stationId)
      ? currentIds.filter((id) => id !== stationId)
      : [...currentIds, stationId];
    if (nextIds.length === 0) return;

    await fetch("/api/kds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ASSIGN_MENU_STATION", menuItemId, stationIds: nextIds }),
    });
    router.refresh();
  }

  const syncKdsView = useCallback((mode: "ACTIVE" | "READY_HISTORY", station: string) => {
    setViewMode(mode);
    if (station) setSelectedStation(station);
  }, []);

  return (
    <div className="space-y-4">
      <Suspense fallback={null}>
        <KdsViewSync firstStationId={stations[0]?.id ?? "ALL"} onSync={syncKdsView} />
      </Suspense>
      {/* Printable Thermal KOT Area */}
      {printableKot && (
        <pre className="hidden print:block whitespace-pre-wrap font-mono text-xs text-black">
          {printableKot}
        </pre>
      )}

      <div className="no-print mb-4 space-y-3 border-b border-[#E7E5E4] pb-4 dark:border-stone-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {role !== "KITCHEN_STAFF" && (
              <Link href="/orders">
                <Button variant="outline" size="sm">
                  <ArrowLeft className="h-4 w-4" /> Back
                </Button>
              </Link>
            )}
            <div>
              <h1 className="text-lg font-bold text-[#1C1917] dark:text-stone-100">
                {tenantName} · Kitchen Display System
              </h1>
              <p className="text-xs text-[#57534E]">
                Operator: {userName} · Printer: {printerType} · {visibleTickets.length} ticket(s) shown
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={sseConnected ? "emerald" : "amber"}>
              <Wifi className="h-3 w-3" /> {sseConnected ? "Live KDS Sync" : "Reconnecting"}
            </StatusBadge>
            <Button
              size="sm"
              variant={viewMode === "ACTIVE" ? "primary" : "outline"}
              onClick={() => setViewMode("ACTIVE")}
            >
              Active Queue
            </Button>
            <Button
              size="sm"
              variant={viewMode === "READY_HISTORY" ? "emerald" : "outline"}
              onClick={() => setViewMode("READY_HISTORY")}
            >
              Bumped / Ready
            </Button>
            {canConfigureStations && (
              <Button size="sm" variant="outline" onClick={() => setStationConfigOpen((v) => !v)}>
                <Settings2 className="h-4 w-4" /> Station Routing
              </Button>
            )}
          </div>
        </div>

        {/* Station Touch Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSelectedStation("ALL")}
            className={`min-h-[44px] rounded-xl px-4 text-xs font-semibold cursor-pointer ${
              selectedStation === "ALL"
                ? "bg-[#1C1917] text-white"
                : "border border-[#E7E5E4] bg-white text-[#57534E]"
            }`}
          >
            All Stations ({tickets.filter((t) => t.status === "PENDING" || t.status === "PREPARING").length})
          </button>
          {stations.map((st) => {
            const count = tickets.filter(
              (t) => t.stationId === st.id && (t.status === "PENDING" || t.status === "PREPARING"),
            ).length;
            return (
              <button
                key={st.id}
                onClick={() => setSelectedStation(st.id)}
                className={`min-h-[44px] rounded-xl px-4 text-xs font-semibold cursor-pointer ${
                  selectedStation === st.id
                    ? "bg-[#C2410C] text-white"
                    : "border border-[#E7E5E4] bg-white text-[#1C1917]"
                }`}
              >
                {st.name} ({count})
              </button>
            );
          })}
        </div>

        {toast && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            {toast}
          </div>
        )}
      </div>

      {/* Station Routing Config Drawer (Owner/Manager) */}
      {stationConfigOpen && canConfigureStations && (
        <Card className="no-print mb-5 p-4">
          <h2 className="mb-3 text-sm font-semibold">Assign Menu Items to Kitchen Stations</h2>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
            {menuItems.map((item) => (
              <div key={item.id} className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-3 text-xs">
                <p className="font-semibold">{item.name}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {stations.map((st) => {
                    const active = item.stationIds.includes(st.id);
                    return (
                      <button
                        key={st.id}
                        onClick={() => toggleMenuStation(item.id, st.id, item.stationIds)}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer ${
                          active ? "bg-[#047857] text-white" : "border border-[#E7E5E4] bg-white text-[#57534E]"
                        }`}
                      >
                        {st.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Landscape Tablet Grid */}
      {visibleTickets.length === 0 ? (
        <Card className="no-print p-12 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[#047857]" />
          <p className="mt-3 text-base font-semibold">
            {viewMode === "ACTIVE" ? "All station tickets cleared!" : "No bumped tickets yet."}
          </p>
        </Card>
      ) : (
        <div className="no-print grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleTickets.map((ticket) => {
            const delayed = ticket.isDelayed || isOver12Mins(ticket.createdAt);
            const isReady = ticket.status === "READY" || ticket.status === "SERVED";

            return (
              <Card
                key={ticket.id}
                className={`flex flex-col justify-between border-2 p-4 ${
                  delayed && !isReady
                    ? "border-rose-500 bg-rose-50/20"
                    : isReady
                      ? "border-emerald-500"
                      : ticket.status === "PREPARING"
                        ? "border-[#C2410C]"
                        : "border-amber-400"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between border-b border-[#E7E5E4] pb-3">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xl font-bold text-[#1C1917]">
                          {ticket.orderNumber}
                        </span>
                        {ticket.tableCode && (
                          <span className="rounded-md bg-[#1C1917] px-2 py-0.5 font-mono text-xs font-bold text-white">
                            {ticket.tableCode}
                          </span>
                        )}
                        {ticket.priority !== "NORMAL" && (
                          <StatusBadge tone="rose">
                            <Flame className="h-3 w-3" /> {ticket.priority}
                          </StatusBadge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs font-semibold text-[#C2410C]">{ticket.stationName}</p>
                      <p className="text-[11px] text-[#57534E]">
                        {ticket.channel} · {ticket.fulfillmentType}
                        {ticket.waiterName ? ` · ${ticket.waiterName}` : ""}
                      </p>
                    </div>

                    <div className="text-right">
                      <StatusBadge tone={isReady ? "emerald" : delayed ? "rose" : "amber"}>
                        {ticket.status}
                      </StatusBadge>
                      <p
                        className={`mt-1 flex items-center justify-end gap-1 font-mono text-sm font-bold ${
                          delayed && !isReady ? "text-rose-600" : "text-[#57534E]"
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" /> {formatElapsed(ticket.createdAt)}
                      </p>
                    </div>
                  </div>

                  {ticket.orderNotes && (
                    <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900">
                      Note: {ticket.orderNotes}
                    </div>
                  )}

                  {/* Item-Level Touch Preparation Controls */}
                  <ul className="my-3.5 space-y-2">
                    {ticket.items.map((item) => {
                      const nextItemStatus =
                        item.status === "PENDING"
                          ? "PREPARING"
                          : item.status === "PREPARING"
                            ? "READY"
                            : "PREPARING";
                      return (
                        <li key={item.id}>
                          <button
                            disabled={busyId === item.id || item.status === "CANCELLED" || item.status === "SERVED"}
                            onClick={() => setItemStatus(item.id, nextItemStatus)}
                            className={`flex min-h-[54px] w-full items-center justify-between gap-2 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                              item.status === "READY" || item.status === "SERVED"
                                ? "border-emerald-300 bg-emerald-50"
                                : item.status === "PREPARING"
                                  ? "border-orange-300 bg-orange-50/70"
                                  : "border-[#E7E5E4] bg-[#FAFAF9]"
                            }`}
                          >
                            <div>
                              <p className="text-base font-bold text-[#1C1917]">
                                <span className="font-mono text-[#C2410C]">{item.quantity}×</span>{" "}
                                {item.itemName}
                              </p>
                              {item.modifiers && (
                                <p className="mt-0.5 text-xs font-semibold text-[#C2410C]">
                                  ↳ {item.modifiers}
                                </p>
                              )}
                              {item.notes && (
                                <p className="mt-0.5 text-xs text-[#57534E]">Note: {item.notes}</p>
                              )}
                            </div>
                            <StatusBadge
                              tone={
                                item.status === "READY" || item.status === "SERVED"
                                  ? "emerald"
                                  : item.status === "PREPARING"
                                    ? "terracotta"
                                    : "slate"
                              }
                            >
                              {item.status}
                            </StatusBadge>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Ticket Bottom Touchscreen Actions */}
                <div className="space-y-2 border-t border-[#E7E5E4] pt-3">
                  {viewMode === "ACTIVE" ? (
                    <div className="grid grid-cols-2 gap-2">
                      {ticket.status === "PENDING" ? (
                        <Button
                          className="min-h-[46px]"
                          disabled={busyId === ticket.id}
                          onClick={() => ticketAction(ticket.id, "START")}
                        >
                          <Play className="h-4 w-4" /> Start Prep
                        </Button>
                      ) : (
                        <Button
                          variant="emerald"
                          className="min-h-[46px]"
                          disabled={busyId === ticket.id}
                          onClick={() => ticketAction(ticket.id, "BUMP")}
                        >
                          <CheckCircle2 className="h-4 w-4" /> Bump Ready
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        className="min-h-[46px]"
                        disabled={busyId === ticket.id}
                        onClick={() => ticketAction(ticket.id, "FLAG_DELAY")}
                      >
                        <AlertTriangle className="h-4 w-4 text-rose-600" /> {delayed ? "Delayed" : "Flag Delay"}
                      </Button>
                    </div>
                  ) : (
                    canReopen && (
                      <Button
                        variant="outline"
                        className="min-h-[44px] w-full"
                        disabled={busyId === ticket.id}
                        onClick={() => ticketAction(ticket.id, "REOPEN")}
                      >
                        <RotateCcw className="h-4 w-4" /> Reopen Ticket
                      </Button>
                    )
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      disabled={busyId === ticket.id}
                      onClick={() => printTicketKot(ticket.id, ticket.printCount > 0)}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      {ticket.printCount > 0 ? `Reprint (${ticket.printCount}×)` : "Print KOT"}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
