"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  UserPlus,
  CalendarCheck2,
  Clock,
  Wifi,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Sparkles,
} from "lucide-react";
import { Button, Card, SectionHeader, StatusBadge } from "@/components/ui/primitives";
import { useLiveEvents } from "@/lib/hooks/use-live-events";

interface HostTableDTO {
  id: string;
  code: string;
  zone: string;
  capacity: number;
  status: string;
  activeGuestCount: number | null;
  occupiedSince: string | null;
  assignedWaiterName: string | null;
}

interface HostReservationDTO {
  id: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  reservationAt: string;
  status: string;
  source: string;
  floorTableId: string | null;
  floorTableCode: string | null;
}

interface HostWaitlistDTO {
  id: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  desiredTime: string;
  status: string;
  offeredTableCode: string | null;
}

type HostViewMode = "all" | "floor" | "reservations" | "walkins" | "waitlist" | "availability" | "checkin";

function HostViewSync({ onView }: { onView: (v: HostViewMode) => void }) {
  const searchParams = useSearchParams();
  const view = searchParams.get("view");
  useEffect(() => {
    const id = setTimeout(() => {
      if (
        view === "floor" ||
        view === "reservations" ||
        view === "walkins" ||
        view === "waitlist" ||
        view === "availability" ||
        view === "checkin"
      ) {
        onView(view);
      } else {
        onView("all");
      }
    }, 0);
    return () => clearTimeout(id);
  }, [view, onView]);
  return null;
}

export function HostClient({
  tenantName,
  timezone,
  turnoverMinutes,
  tables,
  reservations,
  waitlist,
  waiters,
}: {
  tenantName: string;
  timezone: string;
  turnoverMinutes: number;
  tables: HostTableDTO[];
  reservations: HostReservationDTO[];
  waitlist: HostWaitlistDTO[];
  waiters: Array<{ id: string; name: string; role: string }>;
}) {
  const router = useRouter();
  const [hostView, setHostView] = useState<HostViewMode>("all");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);

  // Walk-in form
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("+91 ");
  const [partySize, setPartySize] = useState(2);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [selectedWaiterId, setSelectedWaiterId] = useState(waiters[0]?.id ?? "");

  // Edit reservation modal inline
  const [editingResId, setEditingResId] = useState<string | null>(null);
  const [editPartySize, setEditPartySize] = useState<number>(2);
  const [editTableId, setEditTableId] = useState<string>("");
  const [editTime, setEditTime] = useState<string>("");

  const onEvent = useCallback(() => {
    router.refresh();
  }, [router]);

  const { connected: sseConnected } = useLiveEvents(onEvent);

  useEffect(() => {
    const initId = setTimeout(() => setNowMs(Date.now()), 0);
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => {
      clearTimeout(initId);
      clearInterval(id);
    };
  }, []);

  const availableTables = tables.filter((t) => t.status === "AVAILABLE" || t.status === "RELEASED");
  const occupiedTables = tables.filter((t) => t.status !== "AVAILABLE" && t.status !== "RELEASED");
  const activeReservations = reservations.filter((r) =>
    ["CONFIRMED", "WAITING_CONFIRM", "HELD", "SEATED"].includes(r.status),
  );

  function expectedTurnover(occupiedSince: string | null) {
    if (!occupiedSince || !nowMs) return null;
    const endMs = new Date(occupiedSince).getTime() + turnoverMinutes * 60_000;
    const remMins = Math.round((endMs - nowMs) / 60_000);
    return remMins <= 0 ? "Turn ready" : `~${remMins}m left`;
  }

  async function callHostApi(payload: Record<string, unknown>, msg?: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/host", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: { waitlisted?: boolean; table?: { code: string } };
      };
      if (!json.ok) {
        setFeedback(json.error ?? "Host action failed");
        return false;
      }
      if (json.data?.waitlisted) {
        setFeedback("No free table matched capacity — guest added to Walk-In Waitlist.");
      } else if (json.data?.table) {
        setFeedback(`Guest seated at Table ${json.data.table.code} and waiter notified.`);
      } else if (msg) {
        setFeedback(msg);
      }
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function submitWalkIn(e: React.FormEvent) {
    e.preventDefault();
    const ok = await callHostApi({
      action: "SEAT_WALKIN",
      guestName,
      guestPhone,
      partySize,
      floorTableId: selectedTableId || undefined,
      waiterUserId: selectedWaiterId || undefined,
    });
    if (ok) {
      setGuestName("");
      setGuestPhone("+91 ");
      setSelectedTableId("");
    }
  }

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <HostViewSync onView={setHostView} />
      </Suspense>
      <SectionHeader
        title={`${tenantName} · Host & Reception Workspace`}
        subtitle="Walk-in seating, live floor turnover, reservation check-in, and real-time waiter synchronization."
        action={
          <StatusBadge tone={sseConnected ? "emerald" : "amber"}>
            <Wifi className="h-3 w-3" /> {sseConnected ? "Floor Synced Live" : "Connecting"}
          </StatusBadge>
        }
      />

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["all", "All Reception"],
            ["floor", "Floor Plan"],
            ["reservations", "Today's Reservations"],
            ["walkins", "Walk-ins"],
            ["waitlist", "Waitlist"],
            ["availability", "Table Availability"],
            ["checkin", "Guest Check-in"],
          ] as Array<[HostViewMode, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => {
              setHostView(key);
              router.replace(key === "all" ? "/host" : `/host?view=${key}`);
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
              hostView === key
                ? "bg-[#1C1917] text-white"
                : "border border-[#E7E5E4] bg-white text-[#57534E] hover:border-stone-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Available Tables</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#047857]">{availableTables.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Occupied / Reserved</p>
          <p className="mt-1 font-mono text-2xl font-semibold">{occupiedTables.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Today&apos;s Arrivals</p>
          <p className="mt-1 font-mono text-2xl font-semibold">{activeReservations.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Guests Waiting</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#C2410C]">{waitlist.length}</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Walk-In Intake + Waitlist */}
        {(hostView === "all" || hostView === "walkins" || hostView === "waitlist") && (
          <Card className={`p-5 space-y-5 ${hostView === "all" ? "lg:col-span-5" : "lg:col-span-12"}`}>
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <UserPlus className="h-4 w-4 text-[#C2410C]" /> Seat Walk-In Guest
            </h2>
            <form onSubmit={submitWalkIn} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  required
                  placeholder="Guest Name"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className="h-9 rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
                <input
                  required
                  placeholder="Phone Number"
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  className="h-9 rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-[#57534E]">Party Size</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={partySize}
                    onChange={(e) => setPartySize(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-[#E7E5E4] px-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#57534E]">Assign Table</label>
                  <select
                    value={selectedTableId}
                    onChange={(e) => setSelectedTableId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#E7E5E4] px-2 text-xs"
                  >
                    <option value="">Auto Best-Fit</option>
                    {availableTables
                      .filter((t) => t.capacity >= partySize)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.code} ({t.capacity}p · {t.zone})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#57534E]">Notify Waiter</label>
                  <select
                    value={selectedWaiterId}
                    onChange={(e) => setSelectedWaiterId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#E7E5E4] px-2 text-xs"
                  >
                    <option value="">Any Server</option>
                    {waiters.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <Button type="submit" disabled={busy} className="w-full">
                Seat Walk-In / Add to Waitlist
              </Button>
            </form>
          </div>

          <div className="border-t border-[#E7E5E4] pt-4">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#57534E]">
              <Clock className="h-3.5 w-3.5 text-[#C2410C]" /> Walk-In &amp; Priority Waitlist ({waitlist.length})
            </h3>
            {waitlist.length === 0 ? (
              <p className="text-xs text-[#57534E]">No parties currently waiting.</p>
            ) : (
              <div className="space-y-2">
                {waitlist.map((w) => (
                  <div key={w.id} className="flex items-center justify-between rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-2.5 text-xs">
                    <div>
                      <p className="font-semibold">
                        {w.guestName} ({w.partySize}p)
                      </p>
                      <p className="text-[11px] text-[#57534E]">
                        {w.guestPhone} · {w.offeredTableCode ? `Offered ${w.offeredTableCode}` : w.status}
                      </p>
                    </div>
                    {w.status === "TABLE_OFFERED" && (
                      <Button
                        size="sm"
                        variant="emerald"
                        disabled={busy}
                        onClick={() => callHostApi({ action: "SEAT_WAITLIST", waitlistEntryId: w.id }, "Waitlist party seated")}
                      >
                        Seat Offered
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          </Card>
        )}

        {/* Live Floor Turnover Grid */}
        {(hostView === "all" || hostView === "floor" || hostView === "availability") && (
          <Card className={`p-5 ${hostView === "all" ? "lg:col-span-7" : "lg:col-span-12"}`}>
            <h2 className="mb-3 text-sm font-semibold">
              {hostView === "availability" ? "Live Table Availability" : "Live Floor Plan & Expected Turnover"}
            </h2>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
              {tables
                .filter((t) => (hostView === "availability" ? t.status === "AVAILABLE" || t.status === "RELEASED" : true))
                .map((t) => {
              const free = t.status === "AVAILABLE" || t.status === "RELEASED";
              const turnover = !free ? expectedTurnover(t.occupiedSince) : null;
              return (
                <div
                  key={t.id}
                  className={`rounded-xl border p-3 ${free
                    ? "border-emerald-200 bg-emerald-50/40"
                    : t.status === "FOOD_READY"
                      ? "border-emerald-500 bg-white"
                      : t.status === "BILL_REQUESTED"
                        ? "border-orange-400 bg-orange-50/40"
                        : "border-[#E7E5E4] bg-white"
                    }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-base font-bold">{t.code}</span>
                    <span className="font-mono text-[11px] text-[#57534E]">
                      {t.activeGuestCount ?? t.capacity}p
                    </span>
                  </div>
                  <StatusBadge
                    tone={free ? "emerald" : t.status === "BILL_REQUESTED" ? "terracotta" : "amber"}
                    className="mt-1.5"
                  >
                    {t.status.replace("_", " ")}
                  </StatusBadge>
                  <p className="mt-1.5 truncate text-[11px] text-[#57534E]">
                    {t.assignedWaiterName ?? t.zone}
                  </p>
                  {turnover && (
                    <p className="mt-0.5 font-mono text-[11px] font-medium text-[#C2410C]">{turnover}</p>
                  )}
                  {!free && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      className="mt-2 h-7 w-full text-[11px]"
                      onClick={() => callHostApi({ action: "RELEASE_TABLE", floorTableId: t.id }, `Table ${t.code} released`)}
                    >
                      <Sparkles className="h-3 w-3" /> Release
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          </Card>
        )}
      </div>

      {/* Reservations Management Queue */}
      {(hostView === "all" || hostView === "reservations" || hostView === "checkin") && (
        <Card className="p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <CalendarCheck2 className="h-4 w-4 text-[#C2410C]" />
            {hostView === "checkin" ? "Guest Check-In Queue" : "Today's Reservations & Check-In"}
          </h2>
          <div className="divide-y divide-[#E7E5E4]">
            {activeReservations
              .filter((r) => (hostView === "checkin" ? r.status !== "SEATED" : true))
              .map((r) => {
            const isEditing = editingResId === r.id;
            return (
              <div key={r.id} className="py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{r.guestName}</span>
                      <StatusBadge tone={r.status === "SEATED" ? "emerald" : "amber"}>{r.status}</StatusBadge>
                      <span className="rounded bg-stone-100 px-2 py-0.5 font-mono text-xs font-semibold">
                        {r.floorTableCode ?? "Unassigned"}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-[#57534E]">
                      {new Intl.DateTimeFormat("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: timezone,
                      }).format(new Date(r.reservationAt))}{" "}
                      · {r.partySize} guests · {r.guestPhone}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {r.status !== "SEATED" && (
                      <Button
                        size="sm"
                        variant="emerald"
                        disabled={busy}
                        onClick={() =>
                          callHostApi(
                            {
                              action: "RESERVATION_ACTION",
                              reservationId: r.id,
                              resAction: "CHECK_IN_SEAT",
                              waiterUserId: selectedWaiterId || undefined,
                            },
                            `${r.guestName} checked in & seated`,
                          )
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Check-In &amp; Seat
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingResId(isEditing ? null : r.id);
                        setEditPartySize(r.partySize);
                        setEditTableId(r.floorTableId ?? "");
                        setEditTime(r.reservationAt.slice(0, 16));
                      }}
                    >
                      Edit Time / Table
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        callHostApi(
                          { action: "RESERVATION_ACTION", reservationId: r.id, resAction: "NO_SHOW" },
                          "Marked no-show and triggered waitlist backfill",
                        )
                      }
                    >
                      <AlertCircle className="h-3.5 w-3.5 text-amber-600" /> No-Show
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        callHostApi(
                          { action: "RESERVATION_ACTION", reservationId: r.id, resAction: "CANCEL" },
                          "Cancelled booking and freed table",
                        )
                      }
                    >
                      <XCircle className="h-3.5 w-3.5 text-rose-600" /> Cancel
                    </Button>
                  </div>
                </div>

                {isEditing && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#FAFAF9] p-2.5 text-xs">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={editPartySize}
                      onChange={(e) => setEditPartySize(Number(e.target.value))}
                      className="h-8 w-16 rounded border border-[#E7E5E4] px-2 font-mono"
                    />
                    <select
                      value={editTableId}
                      onChange={(e) => setEditTableId(e.target.value)}
                      className="h-8 rounded border border-[#E7E5E4] px-2"
                    >
                      <option value="">Keep Current Table</option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          Table {t.code} ({t.capacity}p)
                        </option>
                      ))}
                    </select>
                    <input
                      type="datetime-local"
                      value={editTime}
                      onChange={(e) => setEditTime(e.target.value)}
                      className="h-8 rounded border border-[#E7E5E4] px-2 font-mono"
                    />
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        callHostApi(
                          {
                            action: "RESERVATION_ACTION",
                            reservationId: r.id,
                            resAction: "UPDATE_DETAILS",
                            partySize: editPartySize,
                            floorTableId: editTableId || undefined,
                            reservationAt: editTime ? new Date(editTime).toISOString() : undefined,
                          },
                          "Reservation updated",
                        );
                        setEditingResId(null);
                      }}
                    >
                      Save Changes
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </Card>
      )}
    </div>
  );
}

