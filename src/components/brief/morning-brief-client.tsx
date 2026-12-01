"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  RefreshCw,
  ShoppingBag,
  Users,
  Wallet,
  PackageCheck,
  MessageSquareWarning,
  Megaphone,
  UserCheck,
  ArrowUpRight,
  Send,
} from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency } from "@/lib/format";

export interface BriefActionItem {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  urgency: string;
  targetEntityType: string;
  targetEntityId: string;
}

export interface ModuleHealthEntry {
  status: string;
  detail: string;
}

export interface MorningBriefClientProps {
  tenantName: string;
  currencySymbol: string;
  greeting: string;
  dateLabel: string;
  coversBooked: number;
  usualCovers: number;
  totalOrders: number;
  totalSales: number;
  channelSplit: Record<string, number>;
  moduleHealth: Record<string, ModuleHealthEntry>;
  actionItems: BriefActionItem[];
}

const MODULE_LINKS: Record<string, { label: string; href: string }> = {
  reservations: { label: "24/7 Reservations", href: "/reservations" },
  orders: { label: "Unified Orders & KDS", href: "/orders" },
  noShow: { label: "No-Show & Waitlist", href: "/waitlist" },
  reviews: { label: "Review Routing", href: "/reviews" },
  promos: { label: "Demand-Dip Promos", href: "/promos" },
  inventory: { label: "Recipe BOM & POs", href: "/inventory" },
  roster: { label: "Staff Rosters", href: "/roster" },
};

export function MorningBriefClient(props: MorningBriefClientProps) {
  const router = useRouter();
  const [resolvedIds, setResolvedIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});
  const [voucherCodes, setVoucherCodes] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  const items = props.actionItems.filter((item) => !resolvedIds.includes(item.id));

  const coversDelta = props.coversBooked - props.usualCovers;
  const coversDeltaText =
    coversDelta >= 0 ? `+${coversDelta} vs. usual` : `${coversDelta} vs. usual`;

  async function refreshBrief() {
    setRefreshing(true);
    try {
      await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REFRESH_BRIEF" }),
      });
      router.refresh();
      setToast("Morning Brief recomputed with live metrics.");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleAction(item: BriefActionItem) {
    setBusyId(item.id);
    setToast(null);
    try {
      let payload: Record<string, unknown> | null = null;
      if (item.category === "PURCHASE_ORDER") {
        payload = {
          action: "APPROVE_PO",
          actionItemId: item.id,
          purchaseOrderId: item.targetEntityId,
        };
      } else if (item.category === "NEGATIVE_REVIEW") {
        const reply =
          replyTexts[item.id]?.trim() ||
          "Thank you for letting us know—our kitchen team has addressed this and we would love to host you again.";
        const voucher = voucherCodes[item.id]?.trim() || "SORRY15";
        payload = {
          action: "REPLY_REVIEW",
          actionItemId: item.id,
          reviewId: item.targetEntityId,
          ownerReply: reply,
          voucherCode: voucher,
        };
      } else if (item.category === "PROMO_APPROVAL") {
        payload = {
          action: "APPROVE_PROMO",
          actionItemId: item.id,
          campaignId: item.targetEntityId,
        };
      } else {
        payload = { action: "DISMISS", actionItemId: item.id };
      }

      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (json.ok) {
        setResolvedIds((prev) => [...prev, item.id]);
        setToast(`Completed: ${item.title}`);
        router.refresh();
      } else {
        setToast(json.error ?? "Action failed");
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header Greeting */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs uppercase tracking-wider text-[#57534E] dark:text-stone-400">
              7:00 AM Executive Brief · {props.dateLabel}
            </span>
            <StatusBadge tone="emerald">All Systems Synced</StatusBadge>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-stone-100">
            {props.greeting}
          </h1>
          <p className="text-sm text-[#57534E] dark:text-stone-400">
            Here is what happened overnight and the {items.length} item{items.length === 1 ? "" : "s"} needing your 1-tap decision at {props.tenantName}.
          </p>
        </div>

        <Button variant="outline" onClick={refreshBrief} disabled={refreshing}>
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh Brief
        </Button>
      </div>

      {toast && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* 3 Headline KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-[#57534E] dark:text-stone-400">
              Covers Booked
            </span>
            <Users className="h-4 w-4 text-[#C2410C]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-mono text-3xl font-semibold text-[#1C1917] dark:text-stone-100">
              {props.coversBooked}
            </span>
            <StatusBadge tone={coversDelta >= 0 ? "emerald" : "amber"}>
              {coversDeltaText}
            </StatusBadge>
          </div>
          <p className="mt-2 text-xs text-[#57534E] dark:text-stone-400">
            4-week rolling usual: <span className="font-mono">{props.usualCovers}</span> covers
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-[#57534E] dark:text-stone-400">
              Total Orders
            </span>
            <ShoppingBag className="h-4 w-4 text-[#C2410C]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-mono text-3xl font-semibold text-[#1C1917] dark:text-stone-100">
              {props.totalOrders}
            </span>
            <StatusBadge tone="slate">All Channels</StatusBadge>
          </div>
          <p className="mt-2 truncate text-xs text-[#57534E] dark:text-stone-400">
            {Object.keys(props.channelSplit).length > 0
              ? Object.keys(props.channelSplit).join(" · ")
              : "Aggregators + Direct Web"}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-[#57534E] dark:text-stone-400">
              Total Sales
            </span>
            <Wallet className="h-4 w-4 text-[#047857]" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-mono text-3xl font-semibold text-[#1C1917] dark:text-stone-100">
              {formatCurrency(props.totalSales, props.currencySymbol)}
            </span>
            <StatusBadge tone="emerald">Live Revenue</StatusBadge>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-[#57534E] dark:text-stone-400">
            {Object.entries(props.channelSplit).map(([ch, amt]) => (
              <span key={ch}>
                {ch}: {formatCurrency(amt, props.currencySymbol)}
              </span>
            ))}
          </div>
        </Card>
      </div>

      {/* Needs You Approval Queue */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E7E5E4] px-5 py-4 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold text-[#1C1917] dark:text-stone-100">
              Needs You
            </h2>
            <StatusBadge tone={items.length > 0 ? "amber" : "emerald"}>
              {items.length} need you
            </StatusBadge>
          </div>
          <span className="text-xs text-[#57534E] dark:text-stone-400">
            1-tap approvals & private escalations
          </span>
        </div>

        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center px-4">
            <CheckCircle2 className="h-8 w-8 text-[#047857]" />
            <p className="mt-2 text-sm font-medium text-[#1C1917] dark:text-stone-100">
              Morning queue cleared
            </p>
            <p className="mt-1 text-xs text-[#57534E] dark:text-stone-400">
              All 7 AI operations modules are running autonomously. Use the Live Simulator to test new triggers.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
            {items.map((item) => {
              const isBusy = busyId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.category === "PURCHASE_ORDER" && (
                        <StatusBadge tone="amber">
                          <PackageCheck className="h-3 w-3" /> Supplier PO Draft
                        </StatusBadge>
                      )}
                      {item.category === "NEGATIVE_REVIEW" && (
                        <StatusBadge tone="rose">
                          <MessageSquareWarning className="h-3 w-3" /> Private Escalation
                        </StatusBadge>
                      )}
                      {item.category === "PROMO_APPROVAL" && (
                        <StatusBadge tone="terracotta">
                          <Megaphone className="h-3 w-3" /> Demand-Dip Promo
                        </StatusBadge>
                      )}
                      {item.category === "SICK_SHIFT" && (
                        <StatusBadge tone="rose">
                          <UserCheck className="h-3 w-3" /> Uncovered Shift
                        </StatusBadge>
                      )}
                      <span className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-[#57534E] dark:text-stone-400">
                      {item.subtitle}
                    </p>

                    {item.category === "NEGATIVE_REVIEW" && (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          placeholder="Personal apology reply..."
                          value={replyTexts[item.id] ?? ""}
                          onChange={(e) =>
                            setReplyTexts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          className="h-8 flex-1 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 text-xs outline-none focus:border-[#C2410C] dark:border-stone-700 dark:bg-stone-950"
                        />
                        <input
                          type="text"
                          placeholder="Voucher (e.g. SORRY15)"
                          value={voucherCodes[item.id] ?? "SORRY15"}
                          onChange={(e) =>
                            setVoucherCodes((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          className="h-8 w-full sm:w-36 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 font-mono text-xs outline-none focus:border-[#C2410C] dark:border-stone-700 dark:bg-stone-950"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {item.category === "PURCHASE_ORDER" && (
                      <>
                        <Link href="/inventory">
                          <Button variant="outline" size="sm">
                            Inspect Stock
                          </Button>
                        </Link>
                        <Button
                          variant="emerald"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleAction(item)}
                        >
                          {isBusy ? "Sending..." : "Approve Order"}
                        </Button>
                      </>
                    )}
                    {item.category === "NEGATIVE_REVIEW" && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleAction(item)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        {isBusy ? "Sending..." : "Send Private Reply"}
                      </Button>
                    )}
                    {item.category === "PROMO_APPROVAL" && (
                      <>
                        <Link href="/promos">
                          <Button variant="outline" size="sm">
                            Edit Copy
                          </Button>
                        </Link>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleAction(item)}
                        >
                          {isBusy ? "Broadcasting..." : "1-Tap Send Promo"}
                        </Button>
                      </>
                    )}
                    {item.category === "SICK_SHIFT" && (
                      <Link href="/roster">
                        <Button variant="primary" size="sm">
                          Open Roster Grid
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Compact Module Health Strip */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
            AI Autopilot Module Health
          </h2>
          <span className="text-xs text-[#57534E] dark:text-stone-400">
            Click any module to inspect logs & controls
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(MODULE_LINKS).map(([key, meta]) => {
            const health = props.moduleHealth[key] ?? {
              status: "Active",
              detail: "Monitoring cleanly",
            };
            const isAttention = health.status.toLowerCase() === "attention";
            return (
              <Link key={key} href={meta.href}>
                <Card className="p-3.5 transition-colors hover:border-stone-300 dark:hover:border-stone-700">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1C1917] dark:text-stone-100">
                      {meta.label}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#57534E]" />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <StatusBadge tone={isAttention ? "amber" : "emerald"}>
                      {health.status}
                    </StatusBadge>
                    <span className="truncate text-[11px] text-[#57534E] dark:text-stone-400">
                      {health.detail}
                    </span>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
