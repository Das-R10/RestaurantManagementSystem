"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Megaphone, TrendingDown, Users, Send, Sparkles } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency, formatTimeShort } from "@/lib/format";

export function PromosClient({
  coverStats,
  customers,
  campaigns,
  currencySymbol,
  dipThresholdPct,
  timezone,
}: {
  coverStats: Array<{
    id: string;
    dayIndex: number;
    dayLabel: string;
    daypart: string;
    usualCovers: number;
    bookedCovers: number;
    projectedCovers: number;
    dipPct: number;
    isDipFlagged: boolean;
  }>;
  customers: Array<{
    id: string;
    name: string;
    phone: string;
    segment: string;
    visitCount: number;
    orderCount: number;
    totalSpend: number;
    favoriteItem: string | null;
  }>;
  campaigns: Array<{
    id: string;
    title: string;
    offerText: string;
    promoPriceLabel: string;
    targetSegment: string;
    recipientCount: number;
    status: string;
    daypart: string;
    dipPctDetected: number | null;
    sentAt: string | null;
    redemptionsCount: number;
    revenueAttributed: number;
  }>;
  currencySymbol: string;
  dipThresholdPct: number;
  timezone: string;
}) {
  const router = useRouter();
  const [segmentFilter, setSegmentFilter] = useState("ALL");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  // Aggregate Mon-Sun chart points (Lunch focus or combined)
  const dayMap = new Map<
    string,
    { day: string; usual: number; projected: number; booked: number; isDip: boolean }
  >();
  for (const s of coverStats) {
    const cur = dayMap.get(s.dayLabel) ?? {
      day: s.dayLabel,
      usual: 0,
      projected: 0,
      booked: 0,
      isDip: false,
    };
    cur.usual += s.usualCovers;
    cur.projected += s.projectedCovers;
    cur.booked += s.bookedCovers;
    if (s.isDipFlagged) cur.isDip = true;
    dayMap.set(s.dayLabel, cur);
  }
  const chartData = Array.from(dayMap.values());
  const flaggedDips = coverStats.filter((c) => c.isDipFlagged);

  const visibleCustomers =
    segmentFilter === "ALL"
      ? customers
      : customers.filter((c) => c.segment === segmentFilter);

  async function callPromoApi(payload: Record<string, unknown>, msg: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/promos", {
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
            Demand-Dip Detection & Regulars CRM
          </h1>
          <p className="text-sm text-[#57534E] dark:text-stone-400">
            Flags covers ≥{dipThresholdPct}% below 4-week rolling average and drafts targeted Regulars promos before 11:00 AM.
          </p>
        </div>
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            callPromoApi(
              { action: "DETECT_DIPS" },
              "Scanned 7-day covers forecast against 4-week average.",
            )
          }
        >
          <Sparkles className="h-3.5 w-3.5" /> Run Dip Forecast Check
        </Button>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {banner}
        </div>
      )}

      {/* Dip Alert Strip */}
      {flaggedDips.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/60 dark:bg-amber-950/40">
          <TrendingDown className="h-4 w-4 text-amber-700 dark:text-amber-400" />
          <div className="text-xs text-amber-950 dark:text-amber-200">
            {flaggedDips.map((d) => (
              <span key={d.id} className="mr-4 font-medium">
                <span className="font-mono font-bold">{d.dipPct}%</span> {d.dayLabel}{" "}
                {d.daypart.toLowerCase()} · dip detected ({d.projectedCovers} vs {d.usualCovers} usual)
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Covers Forecast Chart + Campaigns */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                Mon–Sun Covers vs. Historical Usual
              </h2>
              <p className="text-xs text-[#57534E]">
                Projected & booked covers compared against 4-week average
              </p>
            </div>
            <StatusBadge tone="amber">11 AM Cutoff</StatusBadge>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" />
                <XAxis dataKey="day" tick={{ fontSize: 12, fill: "#57534E" }} />
                <YAxis tick={{ fontSize: 12, fill: "#57534E" }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="usual" name="Usual Avg" fill="#A8A29E" radius={[4, 4, 0, 0]} />
                <Bar dataKey="projected" name="Projected" fill="#C2410C" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-5 overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E7E5E4] px-5 py-3.5 dark:border-stone-800">
            <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
              Targeted Promo Broadcasts
            </h2>
            <Megaphone className="h-4 w-4 text-[#C2410C]" />
          </div>
          <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
            {campaigns.map((camp) => (
              <div key={camp.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                    {camp.title}
                  </span>
                  <StatusBadge tone={camp.status === "SENT" ? "emerald" : "amber"}>
                    {camp.status}
                  </StatusBadge>
                </div>
                <p className="text-xs text-[#57534E] dark:text-stone-400">
                  {camp.offerText}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[11px] text-[#57534E]">
                  <span>
                    {camp.recipientCount} {camp.targetSegment.toLowerCase()}s ·{" "}
                    {camp.sentAt
                      ? `Sent ${formatTimeShort(camp.sentAt, timezone)}`
                      : "Pending 11 AM send"}
                  </span>
                  {camp.status === "SENT" ? (
                    <span className="text-[#047857] font-semibold">
                      {camp.redemptionsCount} redeemed (
                      {formatCurrency(camp.revenueAttributed, currencySymbol)})
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        callPromoApi(
                          { action: "SEND_CAMPAIGN", campaignId: camp.id },
                          `Broadcast sent to ${camp.recipientCount} regulars!`,
                        )
                      }
                    >
                      <Send className="h-3 w-3" /> Send Broadcast
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Regulars CRM */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7E5E4] px-5 py-3.5 dark:border-stone-800">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#C2410C]" />
            <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
              Regulars & Diner CRM ({customers.length})
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {["ALL", "VIP", "REGULAR", "LUNCH_CROWD", "LAPSED"].map((seg) => (
              <button
                key={seg}
                onClick={() => setSegmentFilter(seg)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  segmentFilter === seg
                    ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                    : "bg-stone-100 text-[#57534E] dark:bg-stone-800 dark:text-stone-300"
                }`}
              >
                {seg.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-[#57534E] dark:border-stone-800 dark:bg-stone-950">
              <tr>
                <th className="px-5 py-2.5 font-medium">Guest</th>
                <th className="px-4 py-2.5 font-medium">Segment</th>
                <th className="px-4 py-2.5 font-medium">Visits / Orders</th>
                <th className="px-4 py-2.5 font-medium">Total Spend</th>
                <th className="px-5 py-2.5 font-medium">Favorite Item</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
              {visibleCustomers.map((c) => (
                <tr key={c.id}>
                  <td className="px-5 py-3">
                    <p className="font-medium text-[#1C1917] dark:text-stone-100">{c.name}</p>
                    <p className="font-mono text-[11px] text-[#57534E]">{c.phone}</p>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      tone={
                        c.segment === "VIP"
                          ? "emerald"
                          : c.segment === "LAPSED"
                            ? "rose"
                            : "slate"
                      }
                    >
                      {c.segment}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    {c.visitCount} visits · {c.orderCount} orders
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold">
                    {formatCurrency(c.totalSpend, currencySymbol)}
                  </td>
                  <td className="px-5 py-3 text-[#57534E]">{c.favoriteItem ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
