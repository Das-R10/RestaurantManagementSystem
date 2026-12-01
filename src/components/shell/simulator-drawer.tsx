"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Play,
  MessageSquare,
  ShoppingBag,
  Clock,
  Star,
  TrendingDown,
  PackageOpen,
  UserX,
  Sun,
  CheckCircle2,
  Loader2,
  Smartphone,
  DoorOpen,
  QrCode,
  ReceiptText,
} from "lucide-react";
import { Button, StatusBadge } from "@/components/ui/primitives";

const SIMULATOR_EVENTS = [
  {
    id: "MIDNIGHT_BOOKING",
    title: "Simulate Midnight WhatsApp Booking",
    description:
      'Guest sends "Hi! Table for 4 tomorrow, 8pm?" → AI checks floor plan, holds best-fit table & sends confirmation + Maps link.',
    icon: MessageSquare,
    badge: "Module 01",
  },
  {
    id: "INCOMING_ORDER",
    title: "Simulate Incoming Delivery Order",
    description:
      "Injects a live Swiggy/Zomato/GrabFood/Web order → updates queue, pops KOT on KDS & deducts Recipe BOM stock.",
    icon: ShoppingBag,
    badge: "Module 02 + 06",
  },
  {
    id: "NOSHOW_TIMEOUT",
    title: "Simulate 2h No-Show Timeout",
    description:
      "Marks unconfirmed guest as No Reply → releases table & texts best-fit waitlisted party to claim.",
    icon: Clock,
    badge: "Module 03",
  },
  {
    id: "NEXT_MORNING_REVIEWS",
    title: "Simulate Next-Morning Reviews",
    description:
      "Injects 1x 5★ positive review (routed to Google) + 1x 3★ negative feedback (held privately in Needs You).",
    icon: Star,
    badge: "Module 04",
  },
  {
    id: "QUIET_TUESDAY_DIP",
    title: "Simulate Quiet Tuesday Dip",
    description:
      "Flags 38% Tuesday lunch covers dip and drafts a targeted Regulars promo broadcast before 11 AM.",
    icon: TrendingDown,
    badge: "Module 05",
  },
  {
    id: "LOW_STOCK_TRIGGER",
    title: "Simulate Low-Stock Trigger",
    description:
      "Drops an ingredient to 14% → groups by supplier & drafts a 1-tap Purchase Order in Needs You.",
    icon: PackageOpen,
    badge: "Module 06",
  },
  {
    id: "STAFF_SICK_CALL",
    title: "Simulate Staff Sick Call",
    description:
      "Marks a Saturday shift sick → pings qualified off-duty standby & auto-confirms replacement.",
    icon: UserX,
    badge: "Module 07",
  },
  {
    id: "GENERATE_MORNING_BRIEF",
    title: "Generate 7:00 AM Morning Brief",
    description:
      "Recomputes today's KPIs, channel splits, module health strip & pending Needs You queue.",
    icon: Sun,
    badge: "Module 08",
  },
  {
    id: "WAITER_POS_ORDER",
    title: "Simulate Waiter Dine-In Order",
    description:
      "Waiter fires a multi-item POS order on Table T1 -> splits tickets across KDS stations.",
    icon: Smartphone,
    badge: "Waiter POS",
  },
  {
    id: "HOST_WALKIN_SEAT",
    title: "Simulate Host Walk-In Seating",
    description:
      "Host seats a 4-guest walk-in at an open table (or waitlists if full) -> syncs Waiter floor.",
    icon: DoorOpen,
    badge: "Host Desk",
  },
  {
    id: "QR_TABLE_ORDER",
    title: "Simulate Verified Table QR Order",
    description:
      "Guest scans signed table QR code and submits a dine-in order directly to Kitchen.",
    icon: QrCode,
    badge: "QR Ordering",
  },
  {
    id: "POS_BILL_SETTLED",
    title: "Simulate GST Bill & UPI Settlement",
    description:
      "Generates GST invoice on an open check, settles via UPI, deducts BOM & marks table CLEANING.",
    icon: ReceiptText,
    badge: "POS Billing",
  },
] as const;

export function SimulatorDrawer({
  open,
  onClose,
  tenantName,
}: {
  open: boolean;
  onClose: () => void;
  tenantName: string;
}) {
  const router = useRouter();
  const [runningId, setRunningId] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{ ok: boolean; message: string } | null>(null);

  if (!open) return null;

  async function triggerEvent(eventId: string) {
    setRunningId(eventId);
    setLastResult(null);
    try {
      const res = await fetch("/api/simulator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: eventId }),
      });
      const json = (await res.json()) as { ok: boolean; message?: string; error?: string };
      setLastResult({
        ok: json.ok,
        message: json.ok ? json.message ?? "Event simulated." : json.error ?? "Failed",
      });
      router.refresh();
    } catch {
      setLastResult({ ok: false, message: "Network error triggering simulation." });
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-stone-950/35">
      <div className="flex h-full w-full max-w-md flex-col border-l border-[#E7E5E4] bg-white shadow-xl dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center justify-between border-b border-[#E7E5E4] px-5 py-4 dark:border-stone-800">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-[#1C1917] dark:text-stone-100">
                Simulate Live Event
              </h2>
              <StatusBadge tone="amber">Sandbox Demo</StatusBadge>
            </div>
            <p className="mt-0.5 text-xs text-[#57534E] dark:text-stone-400">
              Trigger real database workflows for <span className="font-medium">{tenantName}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Simulator"
            className="rounded-lg p-1.5 text-[#57534E] hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {lastResult && (
          <div
            className={`mx-5 mt-4 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
              lastResult.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
                : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
            }`}
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{lastResult.message}</span>
          </div>
        )}

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {SIMULATOR_EVENTS.map((ev) => {
            const Icon = ev.icon;
            const isRunning = runningId === ev.id;
            return (
              <div
                key={ev.id}
                className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3.5 transition-colors hover:border-stone-300 dark:border-stone-800 dark:bg-stone-950"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5 rounded-lg border border-[#E7E5E4] bg-white p-2 text-[#C2410C] dark:border-stone-800 dark:bg-stone-900">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-[#1C1917] dark:text-stone-100">
                          {ev.title}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-stone-400">
                        {ev.description}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <StatusBadge tone="slate">{ev.badge}</StatusBadge>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={runningId !== null}
                          onClick={() => triggerEvent(ev.id)}
                        >
                          {isRunning ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5 text-[#C2410C]" />
                          )}
                          {isRunning ? "Running..." : "Trigger"}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
