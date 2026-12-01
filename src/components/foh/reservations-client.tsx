"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  MessageSquare,
  Plus,
  Send,
  Users,
  MapPin,
  X,
  Sparkles,
} from "lucide-react";
import { Button, Card, StatusBadge, type BadgeTone } from "@/components/ui/primitives";
import { formatDateTimeShort, formatTimeShort } from "@/lib/format";

export interface FloorTableItem {
  id: string;
  code: string;
  zone: string;
  capacity: number;
  status: string;
}

export interface ReservationItem {
  id: string;
  guestName: string;
  guestPhone: string;
  partySize: number;
  reservationAt: string;
  status: string;
  source: string;
  notes: string | null;
  floorTable: { id: string; code: string; zone: string; capacity: number } | null;
}

export interface ThreadMessageItem {
  id: string;
  direction: string;
  senderType: string;
  body: string;
  toolUsed: string | null;
  createdAt: string;
}

export interface ConversationThreadItem {
  id: string;
  customerPhone: string;
  customerName: string;
  autopilotEnabled: boolean;
  lastMessageAt: string;
  messages: ThreadMessageItem[];
}

const TABLE_STATUS_STYLE: Record<string, { tone: BadgeTone; border: string }> = {
  AVAILABLE: { tone: "emerald", border: "border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20" },
  HELD: { tone: "amber", border: "border-amber-200 bg-amber-50/50 dark:border-amber-900/50 dark:bg-amber-950/20" },
  CONFIRMED: { tone: "terracotta", border: "border-orange-200 bg-orange-50/50 dark:border-orange-900/50 dark:bg-orange-950/20" },
  SEATED: { tone: "slate", border: "border-stone-300 bg-stone-100 dark:border-stone-700 dark:bg-stone-800/80" },
  RELEASED: { tone: "rose", border: "border-rose-200 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20" },
};

export function ReservationsClient({
  tables,
  reservations,
  threads,
  timezone,
  mapsUrl,
}: {
  tables: FloorTableItem[];
  reservations: ReservationItem[];
  threads: ConversationThreadItem[];
  timezone: string;
  mapsUrl: string;
}) {
  const router = useRouter();
  const [zoneFilter, setZoneFilter] = useState<string>("ALL");
  const [selectedTable, setSelectedTable] = useState<FloorTableItem | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<string>(threads[0]?.id ?? "");
  const [replyText, setReplyText] = useState("");
  const [guestTestText, setGuestTestText] = useState("Hi! Table for 4 tomorrow, 8pm?");
  const [guestTestName, setGuestTestName] = useState("Nikhil Rao");
  const guestTestPhone = "+91 98111 44556";
  const [bookingModal, setBookingModal] = useState(false);
  const [newBooking, setNewBooking] = useState({
    guestName: "",
    guestPhone: "",
    partySize: 4,
    hoursAhead: 2,
    notes: "",
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const visibleTables =
    zoneFilter === "ALL" ? tables : tables.filter((t) => t.zone === zoneFilter);
  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];

  async function postReservationAction(payload: Record<string, unknown>, msg?: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) {
        setFeedback(json.error ?? "Action failed");
      } else if (msg) {
        setFeedback(msg);
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#1C1917] dark:text-stone-100">
            24/7 WhatsApp Reservations & Floor Plan
          </h1>
          <p className="text-sm text-[#57534E] dark:text-stone-400">
            Deterministic table holds, zero double-booking, and live WhatsApp AI autopilot threads.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E5E4] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] dark:border-stone-700 dark:bg-stone-900"
          >
            <MapPin className="h-3.5 w-3.5 text-[#C2410C]" />
            Venue Maps Link
          </a>
          <Button size="sm" onClick={() => setBookingModal(true)}>
            <Plus className="h-4 w-4" /> New Reservation
          </Button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs font-medium text-[#1C1917] dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200">
          {feedback}
        </div>
      )}

      {/* Interactive Floor Plan + Upcoming Reservations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7E5E4] pb-3 dark:border-stone-800">
            <div>
              <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                Live Floor Plan ({tables.length} Tables)
              </h2>
              <p className="text-xs text-[#57534E] dark:text-stone-400">
                Click any table to update status or inspect assigned reservation
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {["ALL", "WINDOW", "INDOOR", "PATIO"].map((zone) => (
                <button
                  key={zone}
                  onClick={() => setZoneFilter(zone)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    zoneFilter === zone
                      ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                      : "bg-stone-100 text-[#57534E] hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300"
                  }`}
                >
                  {zone}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {visibleTables.map((table) => {
              const style = TABLE_STATUS_STYLE[table.status] ?? TABLE_STATUS_STYLE.AVAILABLE!;
              const assignedRes = reservations.find(
                (r) =>
                  r.floorTable?.id === table.id &&
                  ["CONFIRMED", "WAITING_CONFIRM", "SEATED", "HELD"].includes(r.status),
              );
              return (
                <button
                  key={table.id}
                  onClick={() => setSelectedTable(table)}
                  className={`flex flex-col justify-between rounded-xl border p-3 text-left transition-all hover:shadow-sm cursor-pointer ${style.border}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-[#1C1917] dark:text-stone-100">
                      {table.code}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-[#57534E] dark:text-stone-300">
                      <Users className="h-3 w-3" /> {table.capacity}
                    </span>
                  </div>
                  <div className="mt-2">
                    <StatusBadge tone={style.tone}>{table.status}</StatusBadge>
                    <p className="mt-1.5 truncate text-[11px] text-[#57534E] dark:text-stone-400">
                      {assignedRes
                        ? `${assignedRes.guestName} · ${formatTimeShort(assignedRes.reservationAt, timezone)}`
                        : `${table.zone.toLowerCase()} zone`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        {/* Reservations Feed */}
        <Card className="flex flex-col lg:col-span-5">
          <div className="border-b border-[#E7E5E4] px-5 py-3.5 dark:border-stone-800">
            <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
              Upcoming & Active Bookings
            </h2>
          </div>
          <div className="max-h-[420px] divide-y divide-[#E7E5E4] overflow-y-auto dark:divide-stone-800">
            {reservations.map((res) => (
              <div key={res.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-[#1C1917] dark:text-stone-100">
                      {res.guestName}
                    </span>
                    <span className="font-mono text-xs text-[#57534E]">
                      {res.partySize} pax · {res.floorTable?.code ?? "TBD"}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-[#57534E] dark:text-stone-400">
                    {formatDateTimeShort(res.reservationAt, timezone)} · {res.source.replace("_", " ")}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge
                    tone={
                      res.status === "CONFIRMED" || res.status === "SEATED"
                        ? "emerald"
                        : res.status === "WAITING_CONFIRM"
                          ? "amber"
                          : res.status === "NO_REPLY" || res.status === "CANCELLED"
                            ? "rose"
                            : "slate"
                    }
                  >
                    {res.status}
                  </StatusBadge>
                  {res.status === "CONFIRMED" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        postReservationAction({
                          action: "UPDATE_RESERVATION_STATUS",
                          reservationId: res.id,
                          status: "SEATED",
                        })
                      }
                    >
                      Seat
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Live WhatsApp Conversation Inbox + Sandbox Agent Tester */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#E7E5E4] px-5 py-4 lg:flex-row lg:items-center lg:justify-between dark:border-stone-800">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#047857]" />
            <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
              Live WhatsApp Conversation Inbox
            </h2>
            <StatusBadge tone="emerald">Deterministic Tool Agent</StatusBadge>
          </div>

          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              postReservationAction(
                {
                  action: "SIMULATE_GUEST_MESSAGE",
                  customerName: guestTestName,
                  customerPhone: guestTestPhone,
                  body: guestTestText,
                },
                "Simulated inbound WhatsApp message processed by AI Agent.",
              );
            }}
          >
            <input
              value={guestTestName}
              onChange={(e) => setGuestTestName(e.target.value)}
              placeholder="Guest Name"
              className="h-8 w-28 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
            />
            <input
              value={guestTestText}
              onChange={(e) => setGuestTestText(e.target.value)}
              placeholder="Simulate guest WhatsApp message..."
              className="h-8 w-64 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
            />
            <Button type="submit" size="sm" variant="primary" disabled={busy}>
              <Sparkles className="h-3.5 w-3.5" /> Test AI Booking
            </Button>
          </form>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12">
          <div className="border-b border-[#E7E5E4] md:col-span-4 md:border-b-0 md:border-r dark:border-stone-800">
            <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
              {threads.map((thread) => (
                <button
                  key={thread.id}
                  onClick={() => setActiveThreadId(thread.id)}
                  className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors cursor-pointer ${
                    activeThread?.id === thread.id
                      ? "bg-stone-100 dark:bg-stone-800"
                      : "hover:bg-stone-50 dark:hover:bg-stone-900"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#1C1917] dark:text-stone-100">
                      {thread.customerName}
                    </p>
                    <p className="truncate font-mono text-xs text-[#57534E]">
                      {thread.customerPhone}
                    </p>
                  </div>
                  <StatusBadge tone={thread.autopilotEnabled ? "emerald" : "slate"}>
                    {thread.autopilotEnabled ? "AI On" : "Manual"}
                  </StatusBadge>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col md:col-span-8">
            {activeThread ? (
              <>
                <div className="flex items-center justify-between border-b border-[#E7E5E4] px-5 py-3 dark:border-stone-800">
                  <div>
                    <p className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                      {activeThread.customerName}
                    </p>
                    <p className="font-mono text-xs text-[#57534E]">
                      {activeThread.customerPhone}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      postReservationAction({
                        action: "TOGGLE_THREAD_AUTOPILOT",
                        threadId: activeThread.id,
                        autopilotEnabled: !activeThread.autopilotEnabled,
                      })
                    }
                  >
                    <Bot className="h-3.5 w-3.5 text-[#047857]" />
                    {activeThread.autopilotEnabled
                      ? "Pause AI (Take Over)"
                      : "Resume AI Autopilot"}
                  </Button>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto bg-[#FAFAF9] p-5 max-h-80 dark:bg-stone-950">
                  {activeThread.messages.map((msg) => {
                    const isInbound = msg.direction === "INBOUND";
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isInbound ? "items-start" : "items-end"}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                            isInbound
                              ? "border-[#E7E5E4] bg-white text-[#1C1917] dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100"
                              : "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100"
                          }`}
                        >
                          <div className="mb-1 flex items-center gap-2 text-[10px] font-medium uppercase tracking-wider text-[#57534E] dark:text-stone-400">
                            <span>{msg.senderType.replace("_", " ")}</span>
                            {msg.toolUsed && (
                              <span className="font-mono text-[#C2410C]">
                                [{msg.toolUsed}]
                              </span>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap">{msg.body}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form
                  className="flex items-center gap-2 border-t border-[#E7E5E4] p-3 dark:border-stone-800"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!replyText.trim()) return;
                    postReservationAction({
                      action: "SEND_STAFF_REPLY",
                      threadId: activeThread.id,
                      body: replyText,
                    });
                    setReplyText("");
                  }}
                >
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Send a manual staff WhatsApp reply..."
                    className="h-9 flex-1 rounded-lg border border-[#E7E5E4] bg-white px-3 text-sm outline-none focus:border-[#C2410C] dark:border-stone-700 dark:bg-stone-900"
                  />
                  <Button type="submit" size="sm" disabled={busy}>
                    <Send className="h-3.5 w-3.5" /> Send
                  </Button>
                </form>
              </>
            ) : (
              <div className="p-10 text-center text-xs text-[#57534E]">
                No WhatsApp threads yet.
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Slide-over Table Inspector */}
      {selectedTable && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-stone-950/30"
          onClick={() => setSelectedTable(null)}
        >
          <div
            className="h-full w-full max-w-sm border-l border-[#E7E5E4] bg-white p-5 dark:border-stone-800 dark:bg-stone-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3 dark:border-stone-800">
              <div>
                <h3 className="font-mono text-base font-bold">
                  Table {selectedTable.code}
                </h3>
                <p className="text-xs text-[#57534E]">
                  {selectedTable.zone} · Seats {selectedTable.capacity} pax
                </p>
              </div>
              <button onClick={() => setSelectedTable(null)} className="p-1 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <p className="text-xs font-medium text-[#57534E]">Set Live Table Status</p>
              <div className="grid grid-cols-2 gap-2">
                {["AVAILABLE", "HELD", "CONFIRMED", "SEATED", "RELEASED"].map((st) => (
                  <Button
                    key={st}
                    size="sm"
                    variant={selectedTable.status === st ? "primary" : "outline"}
                    onClick={async () => {
                      await postReservationAction({
                        action: "UPDATE_TABLE_STATUS",
                        tableId: selectedTable.id,
                        status: st,
                      });
                      setSelectedTable({ ...selectedTable, status: st });
                    }}
                  >
                    {st}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Manual Reservation Modal */}
      {bookingModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4"
          onClick={() => setBookingModal(false)}
        >
          <Card className="w-full max-w-md p-5" >
            <div onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-semibold">New Manual Reservation</h3>
                <button onClick={() => setBookingModal(false)} className="p-1 cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const targetAt = new Date(
                    Date.now() + newBooking.hoursAhead * 60 * 60_000,
                  ).toISOString();
                  await postReservationAction(
                    {
                      action: "CREATE_RESERVATION",
                      guestName: newBooking.guestName,
                      guestPhone: newBooking.guestPhone,
                      partySize: Number(newBooking.partySize),
                      reservationAt: targetAt,
                      notes: newBooking.notes,
                    },
                    "Reservation created & best-fit table locked.",
                  );
                  setBookingModal(false);
                }}
              >
                <input
                  required
                  placeholder="Guest Name"
                  value={newBooking.guestName}
                  onChange={(e) => setNewBooking({ ...newBooking, guestName: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
                <input
                  required
                  placeholder="Phone (+91 / +65 ...)"
                  value={newBooking.guestPhone}
                  onChange={(e) => setNewBooking({ ...newBooking, guestPhone: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-[#57534E]">Party Size</label>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={newBooking.partySize}
                      onChange={(e) =>
                        setNewBooking({ ...newBooking, partySize: Number(e.target.value) })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[#57534E]">Hours From Now</label>
                    <input
                      type="number"
                      min={1}
                      max={48}
                      value={newBooking.hoursAhead}
                      onChange={(e) =>
                        setNewBooking({ ...newBooking, hoursAhead: Number(e.target.value) })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
                    />
                  </div>
                </div>
                <input
                  placeholder="Notes (optional)"
                  value={newBooking.notes}
                  onChange={(e) => setNewBooking({ ...newBooking, notes: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
                />
                <Button type="submit" disabled={busy} className="w-full">
                  Hold Best-Fit Table & Confirm
                </Button>
              </form>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
