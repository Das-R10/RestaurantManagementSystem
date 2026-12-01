"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Users, Sparkles, UserX, CheckCircle2, Clock } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PEAK_DAY_INDICES = new Set([4, 5]); // Fri-Sat peak

export function RosterClient({
  staff,
  shifts,
  coverRequests,
}: {
  staff: Array<{
    id: string;
    name: string;
    role: string;
    maxWeeklyHours: number;
    availabilityNote: string | null;
  }>;
  shifts: Array<{
    id: string;
    staffMemberId: string;
    dayIndex: number;
    startTime: string;
    endTime: string;
    hours: number;
    status: string;
    isPeakWindow: boolean;
    coveredByStaffId: string | null;
  }>;
  coverRequests: Array<{
    id: string;
    shiftId: string;
    candidateName: string;
    sickStaffName: string;
    status: string;
    messageText: string;
  }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const staffMap = new Map(staff.map((s) => [s.id, s]));

  async function callRosterApi(payload: Record<string, unknown>, msg: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/roster", {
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
            Peak-Hour Smart Rosters & Sick-Call Coverage
          </h1>
          <p className="text-sm text-[#57534E] dark:text-stone-400">
            Mon–Sun staff grid highlighting Fri–Sat peak windows with automated WhatsApp standby fill.
          </p>
        </div>
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            callRosterApi(
              { action: "AUTO_GENERATE_PEAK_ROSTER" },
              "Ensured Fri–Sat peak shift coverage across active staff.",
            )
          }
        >
          <Sparkles className="h-3.5 w-3.5" /> Auto-Generate Peak Roster
        </Button>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {banner}
        </div>
      )}

      {/* Staff × Day Grid */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-[#57534E] dark:border-stone-800 dark:bg-stone-950">
              <tr>
                <th className="px-4 py-3 font-semibold">Staff Member</th>
                {DAYS.map((day, idx) => (
                  <th key={day} className="px-3 py-3 font-semibold">
                    <div className="flex items-center gap-1.5">
                      <span>{day}</span>
                      {PEAK_DAY_INDICES.has(idx) && (
                        <StatusBadge tone="terracotta">Peak</StatusBadge>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
              {staff.map((member) => {
                const memberShifts = shifts.filter((s) => s.staffMemberId === member.id);
                const weeklyHours = memberShifts.reduce((sum, s) => sum + s.hours, 0);

                return (
                  <tr key={member.id}>
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold text-[#1C1917] dark:text-stone-100">
                        {member.name}
                      </p>
                      <p className="text-[11px] text-[#57534E]">
                        {member.role.replace("_", " ")} ·{" "}
                        <span className="font-mono">
                          {weeklyHours}/{member.maxWeeklyHours}h
                        </span>
                      </p>
                    </td>
                    {DAYS.map((day, idx) => {
                      const dayShift = memberShifts.find((s) => s.dayIndex === idx);
                      if (!dayShift) {
                        return (
                          <td key={day} className="px-3 py-3 text-center text-stone-400">
                            —
                          </td>
                        );
                      }

                      const coverer = dayShift.coveredByStaffId
                        ? staffMap.get(dayShift.coveredByStaffId)?.name
                        : null;

                      return (
                        <td key={day} className="px-2 py-2.5 align-top">
                          <div
                            className={`rounded-lg border p-2 space-y-1.5 ${
                              dayShift.status === "SICK_UNCOVERED"
                                ? "border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40"
                                : dayShift.status === "COVERED"
                                  ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30"
                                  : dayShift.status === "COVER_OFFERED"
                                    ? "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30"
                                    : "border-[#E7E5E4] bg-white dark:border-stone-800 dark:bg-stone-900"
                            }`}
                          >
                            <p className="font-mono text-[11px] font-semibold">
                              {dayShift.startTime}–{dayShift.endTime}
                            </p>
                            {dayShift.status === "COVERED" && coverer ? (
                              <StatusBadge tone="emerald">
                                {coverer.split(" ")[0]} covers
                              </StatusBadge>
                            ) : dayShift.status === "SICK_UNCOVERED" ? (
                              <StatusBadge tone="rose">Sick · Open</StatusBadge>
                            ) : dayShift.status === "COVER_OFFERED" ? (
                              <StatusBadge tone="amber">Cover ping sent</StatusBadge>
                            ) : (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  callRosterApi(
                                    { action: "REPORT_SICK", shiftId: dayShift.id },
                                    `Marked ${member.name} sick on ${day} and messaged standby cover.`,
                                  )
                                }
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-600 hover:underline cursor-pointer"
                              >
                                <UserX className="h-3 w-3" /> Report Sick
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Sick-Call Auto-Fill Log */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E7E5E4] px-5 py-3.5 dark:border-stone-800">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#C2410C]" />
            <h2 className="text-sm font-semibold text-[#1C1917] dark:text-stone-100">
              Automated Sick-Call Coverage Activity
            </h2>
          </div>
        </div>
        <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
          {coverRequests.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#57534E]">
              No sick-call cover requests triggered yet. Click &quot;Report Sick&quot; on any shift above to test auto-fill.
            </p>
          ) : (
            coverRequests.map((cr) => (
              <div
                key={cr.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div>
                  <p className="text-sm font-medium text-[#1C1917] dark:text-stone-100">
                    Standby offer to <span className="font-semibold">{cr.candidateName}</span>{" "}
                    (covering {cr.sickStaffName})
                  </p>
                  <p className="mt-0.5 text-xs text-[#57534E]">{cr.messageText}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge
                    tone={cr.status === "ACCEPTED" ? "emerald" : "amber"}
                  >
                    {cr.status === "ACCEPTED" ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" /> Accepted
                      </>
                    ) : (
                      <>
                        <Clock className="h-3 w-3" /> {cr.status}
                      </>
                    )}
                  </StatusBadge>
                  {cr.status === "OFFERED" && (
                    <Button
                      size="sm"
                      variant="emerald"
                      disabled={busy}
                      onClick={() =>
                        callRosterApi(
                          { action: "ACCEPT_COVER", coverRequestId: cr.id },
                          `${cr.candidateName} accepted the shift cover!`,
                        )
                      }
                    >
                      Simulate &quot;ACCEPT&quot;
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
