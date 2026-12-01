"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Clock, UserPlus, CheckCircle2, AlertTriangle } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { formatDateTimeShort, formatTimeShort } from "@/lib/format";

export function WaitlistClient({
  reservations,
  waitlist,
  pingHours,
  graceMinutes,
  timezone,
}: {
  reservations: Array<{
    id: string;
    guestName: string;
    guestPhone: string;
    partySize: number;
    reservationAt: string;
    status: string;
    pingSentAt: string | null;
    tableCode: string | null;
  }>;
  waitlist: Array<{
    id: string;
    guestName: string;
    guestPhone: string;
    partySize: number;
    desiredTime: string;
    status: string;
    offeredTableCode: string | null;
    notes: string | null;
  }>;
  pingHours: number;
  graceMinutes: number;
  timezone: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [partySize, setPartySize] = useState(4);

  async function callWaitlistApi(payload: Record<string, unknown>, successMsg: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      setBanner(json.ok ? successMsg : json.error ?? "Action failed");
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
            No-Show Prevention & Waitlist Backfill
          </h1>
          <p className="text-sm text-[#57534E] dark:text-stone-400">
            Auto-pings {pingHours}h before seating · {graceMinutes}m grace window before table release & waitlist cascade.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              callWaitlistApi(
                { action: "SEND_2H_PINGS" },
                "Sent 2h pre-booking WhatsApp confirmation pings.",
              )
            }
          >
            <BellRing className="h-3.5 w-3.5 text-[#C2410C]" />
            Send 2h Pings
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={() =>
              callWaitlistApi(
                { action: "TRIGGER_NO_SHOW" },
                "Checked grace-window timeouts & cascaded freed tables to Waitlist.",
              )
            }
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Process Timeouts & Cascade
          </Button>
        </div>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {banner}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Tonight's Bookings Board */}
        <Card className="lg:col-span-7 overflow-hidden">
          <div className="border-b border-[#E7E5E4] px-5 py-3.5 dark:border-stone-800">
            <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
              Tonight&apos;s Bookings Confirmation Board
            </h2>
          </div>
          <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
            {reservations.map((res) => (
              <div key={res.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                      {res.guestName}
                    </span>
                    <span className="font-mono text-xs text-[#57534E]">
                      {res.tableCode ?? "TBD"} · {res.partySize} pax
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-[#57534E]">
                    {formatDateTimeShort(res.reservationAt, timezone)}
                    {res.pingSentAt
                      ? ` · Ping sent ${formatTimeShort(res.pingSentAt, timezone)}`
                      : ""}
                  </p>
                </div>

                <div className="flex items-center gap-2">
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
                    {res.status === "WAITING_CONFIRM"
                      ? "Waiting (ping sent)"
                      : res.status === "NO_REPLY"
                        ? "No Reply"
                        : res.status}
                  </StatusBadge>
                  {res.status === "WAITING_CONFIRM" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        callWaitlistApi(
                          { action: "TRIGGER_NO_SHOW", reservationId: res.id },
                          `Released ${res.tableCode ?? "table"} and offered to best-fit waitlist party.`,
                        )
                      }
                    >
                      Release & Backfill
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Waitlist Queue & Add Form */}
        <div className="space-y-4 lg:col-span-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#E7E5E4] px-5 py-3.5 dark:border-stone-800">
              <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                Priority Waitlist Cascade
              </h2>
              <Clock className="h-4 w-4 text-[#C2410C]" />
            </div>
            <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
              {waitlist.map((w) => (
                <div key={w.id} className="space-y-2 px-5 py-3.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-[#1C1917] dark:text-stone-100">
                        {w.guestName}{" "}
                        <span className="font-mono text-xs text-[#57534E]">
                          ({w.partySize} pax)
                        </span>
                      </p>
                      <p className="font-mono text-xs text-[#57534E]">
                        {w.guestPhone} · Wants {formatTimeShort(w.desiredTime, timezone)}
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        w.status === "CLAIMED"
                          ? "emerald"
                          : w.status === "TABLE_OFFERED"
                            ? "amber"
                            : "slate"
                      }
                    >
                      {w.status === "TABLE_OFFERED" && w.offeredTableCode
                        ? `${w.offeredTableCode} offered`
                        : w.status}
                    </StatusBadge>
                  </div>
                  {w.status === "TABLE_OFFERED" && (
                    <Button
                      size="sm"
                      variant="emerald"
                      disabled={busy}
                      onClick={() =>
                        callWaitlistApi(
                          { action: "CLAIM_WAITLIST", waitlistEntryId: w.id },
                          `${w.guestName} claimed ${w.offeredTableCode ?? "table"}!`,
                        )
                      }
                      className="w-full"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Simulate Guest &quot;YES&quot; Claim
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-3">
              Add Walk-In / Waitlist Party
            </h3>
            <form
              className="space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                callWaitlistApi(
                  {
                    action: "ADD_WAITLIST",
                    guestName,
                    guestPhone,
                    partySize: Number(partySize),
                    desiredTime: new Date(Date.now() + 90 * 60_000).toISOString(),
                  },
                  "Added party to priority waitlist.",
                );
                setGuestName("");
                setGuestPhone("");
              }}
            >
              <input
                required
                placeholder="Guest Name"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="h-8 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
              <div className="flex gap-2">
                <input
                  required
                  placeholder="Phone"
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  className="h-8 flex-1 rounded-lg border border-[#E7E5E4] px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
                />
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={partySize}
                  onChange={(e) => setPartySize(Number(e.target.value))}
                  className="h-8 w-20 rounded-lg border border-[#E7E5E4] px-2 text-xs dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <Button type="submit" size="sm" variant="outline" disabled={busy} className="w-full">
                <UserPlus className="h-3.5 w-3.5" /> Add to Waitlist
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}
