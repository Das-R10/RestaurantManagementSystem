"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Star, ExternalLink, ShieldAlert, Send, CheckCircle2, MessageCircle } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { formatDateTimeShort } from "@/lib/format";

export function ReviewsClient({
  reviews,
  googleReviewUrl,
  checkInHour,
  keepPublicLinkVisible,
  timezone,
}: {
  reviews: Array<{
    id: string;
    guestName: string;
    guestPhone: string;
    rating: number;
    comment: string;
    sentiment: string;
    routeStatus: string;
    ownerReply: string | null;
    voucherCode: string | null;
    createdAt: string;
  }>;
  googleReviewUrl: string;
  checkInHour: number;
  keepPublicLinkVisible: boolean;
  timezone: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [voucherDrafts, setVoucherDrafts] = useState<Record<string, string>>({});
  const [simForm, setSimForm] = useState({
    guestName: "Priya Sharma",
    guestPhone: "+91 98110 77889",
    rating: 3,
    comment: "Coffee was great, waited 35 mins for food.",
  });

  const avgRating =
    reviews.length > 0
      ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1)
      : "4.8";
  const privateCount = reviews.filter((r) => r.routeStatus === "PRIVATE_ESCALATION").length;
  const googleCount = reviews.filter((r) => r.routeStatus === "ROUTED_TO_GOOGLE").length;

  async function callReviewApi(payload: Record<string, unknown>, msg: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/reviews", {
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
            Next-Morning Check-In & Smart Review Routing
          </h1>
          <p className="text-sm text-[#57534E] dark:text-stone-400">
            {checkInHour}:00 AM WhatsApp check-ins · 4–5★ shared to Google Reviews, 1–3★ escalated privately first.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={googleReviewUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E5E4] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] dark:border-stone-700 dark:bg-stone-900"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Google Review URL
          </a>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              callReviewApi(
                { action: "SEND_MORNING_CHECKINS" },
                "Dispatched 9:00 AM post-dining WhatsApp check-ins.",
              )
            }
          >
            <MessageCircle className="h-3.5 w-3.5" /> Trigger 9 AM Check-Ins
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-[#57534E]">
            Average Rating
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#1C1917] dark:text-stone-100">
            {avgRating} ★
          </p>
          <p className="mt-1 text-xs text-[#57534E]">{reviews.length} total guest check-ins</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-[#57534E]">
            Routed to Google (Public)
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#047857]">{googleCount}</p>
          <p className="mt-1 text-xs text-[#57534E]">
            Policy compliance: {keepPublicLinkVisible ? "Public link accessible" : "Direct only"}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-[#57534E]">
            Sent to You First (Private)
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-rose-600">{privateCount}</p>
          <p className="mt-1 text-xs text-[#57534E]">1–3★ held for owner recovery</p>
        </Card>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {banner}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Feedback Feed */}
        <Card className="lg:col-span-8 divide-y divide-[#E7E5E4] dark:divide-stone-800">
          {reviews.map((rev) => (
            <div key={rev.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-sm font-bold text-[#1C1917] dark:text-stone-100">
                    {rev.rating}.0 ★
                  </span>
                  <span className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
                    {rev.guestName}
                  </span>
                  <span className="font-mono text-xs text-[#57534E]">
                    {formatDateTimeShort(rev.createdAt, timezone)}
                  </span>
                </div>
                <StatusBadge
                  tone={
                    rev.routeStatus === "ROUTED_TO_GOOGLE"
                      ? "emerald"
                      : rev.routeStatus === "PRIVATE_ESCALATION"
                        ? "rose"
                        : "slate"
                  }
                >
                  {rev.routeStatus === "ROUTED_TO_GOOGLE" && (
                    <>
                      <Star className="h-3 w-3" /> Routed to Google (Public)
                    </>
                  )}
                  {rev.routeStatus === "PRIVATE_ESCALATION" && (
                    <>
                      <ShieldAlert className="h-3 w-3" /> Sent to you first · Private
                    </>
                  )}
                  {rev.routeStatus === "RESOLVED" && (
                    <>
                      <CheckCircle2 className="h-3 w-3" /> Resolved privately
                    </>
                  )}
                </StatusBadge>
              </div>

              <p className="text-sm text-[#1C1917] dark:text-stone-200">
                &ldquo;{rev.comment}&rdquo;
              </p>

              {rev.ownerReply && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <span className="font-semibold">Owner Reply:</span> {rev.ownerReply}{" "}
                  {rev.voucherCode && (
                    <span className="ml-1 font-mono font-bold">[{rev.voucherCode}]</span>
                  )}
                </div>
              )}

              {rev.routeStatus === "PRIVATE_ESCALATION" && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    placeholder="Write personal owner apology..."
                    value={replyDrafts[rev.id] ?? ""}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                    }
                    className="h-8 flex-1 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
                  />
                  <input
                    placeholder="Voucher (SORRY15)"
                    value={voucherDrafts[rev.id] ?? "SORRY15"}
                    onChange={(e) =>
                      setVoucherDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                    }
                    className="h-8 w-32 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-2.5 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
                  />
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      callReviewApi(
                        {
                          action: "REPLY_PRIVATE",
                          reviewId: rev.id,
                          ownerReply:
                            replyDrafts[rev.id]?.trim() ||
                            "We're sorry for the wait! Would love to welcome you back.",
                          voucherCode: voucherDrafts[rev.id]?.trim() || "SORRY15",
                        },
                        `Sent private WhatsApp recovery & voucher to ${rev.guestName}.`,
                      )
                    }
                  >
                    <Send className="h-3.5 w-3.5" /> Reply & Resolve
                  </Button>
                </div>
              )}
            </div>
          ))}
        </Card>

        {/* Test Review Router */}
        <Card className="p-5 h-fit lg:col-span-4">
          <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
            Test Sentiment & Rating Router
          </h2>
          <p className="mt-1 text-xs text-[#57534E]">
            Simulate a guest replying to the 9:00 AM WhatsApp check-in.
          </p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              callReviewApi(
                { action: "SUBMIT_REVIEW", ...simForm },
                simForm.rating >= 4
                  ? "4–5★ routed to Google Reviews!"
                  : "1–3★ escalated privately to Morning Brief!",
              );
            }}
          >
            <input
              required
              placeholder="Guest Name"
              value={simForm.guestName}
              onChange={(e) => setSimForm({ ...simForm, guestName: e.target.value })}
              className="h-8 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
            />
            <input
              required
              placeholder="Phone"
              value={simForm.guestPhone}
              onChange={(e) => setSimForm({ ...simForm, guestPhone: e.target.value })}
              className="h-8 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
            />
            <div>
              <label className="text-xs text-[#57534E]">Star Rating (1–5)</label>
              <select
                value={simForm.rating}
                onChange={(e) => setSimForm({ ...simForm, rating: Number(e.target.value) })}
                className="mt-1 h-8 w-full rounded-lg border border-[#E7E5E4] px-2 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                {[5, 4, 3, 2, 1].map((r) => (
                  <option key={r} value={r}>
                    {r} ★ {r >= 4 ? "(Routes to Google)" : "(Private Owner Escalation)"}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              rows={3}
              required
              value={simForm.comment}
              onChange={(e) => setSimForm({ ...simForm, comment: e.target.value })}
              className="w-full rounded-lg border border-[#E7E5E4] p-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
            />
            <Button type="submit" size="sm" disabled={busy} className="w-full">
              Route Review
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
