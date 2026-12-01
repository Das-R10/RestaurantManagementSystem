"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Clock, Shield, Smartphone, User, CheckCircle2, Ban } from "lucide-react";
import { Button, Card, SectionHeader, StatusBadge } from "@/components/ui/primitives";

interface ProfileProps {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    employeeCode: string | null;
    tenantName: string;
    section: string | null;
    phone: string | null;
    maxDiscountPct: number;
    canMergeTables: boolean;
    canProcessRefunds: boolean;
    canReopenKds: boolean;
  };
  attendance: Array<{
    id: string;
    status: string;
    clockInAt: string;
    clockOutAt: string | null;
    breakMinutes: number;
  }>;
  shifts: Array<{
    id: string;
    dayIndex: number;
    startTime: string;
    endTime: string;
    station: string | null;
    staffName: string;
  }>;
  devices: Array<{
    id: string;
    deviceName: string;
    platform: string;
    roleView: string;
    isRevoked: boolean;
    lastSeenAt: string;
  }>;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function TabSync({ onTab }: { onTab: (t: "profile" | "shift") => void }) {
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab");
  useEffect(() => {
    const id = setTimeout(() => {
      onTab(tab === "shift" ? "shift" : "profile");
    }, 0);
    return () => clearTimeout(id);
  }, [tab, onTab]);
  return null;
}

export function ProfileClient({ user, attendance, shifts, devices }: ProfileProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"profile" | "shift">("profile");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const openShift = attendance.find((a) => !a.clockOutAt);

  async function toggleShiftClock() {
    setBusy(true);
    setFeedback(null);
    try {
      const action = openShift ? "CLOCK_OUT" : "CLOCK_IN";
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) {
        setFeedback(json.error ?? "Unable to update shift clock");
      } else {
        setFeedback(action === "CLOCK_IN" ? "Clocked in for shift." : "Clocked out cleanly.");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function revokeDevice(deviceId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REVOKE_DEVICE", deviceId }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      setFeedback(json.ok ? "Device session revoked." : (json.error ?? "Failed to revoke device"));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <TabSync onTab={setActiveTab} />
      </Suspense>

      <SectionHeader
        title={activeTab === "shift" ? "My Shift & Attendance" : "My Profile & Devices"}
        subtitle={`${user.name} · ${user.role.replace("_", " ")} · ${user.tenantName}`}
        action={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={activeTab === "profile" ? "primary" : "outline"}
              onClick={() => {
                setActiveTab("profile");
                router.replace("/profile");
              }}
            >
              <User className="h-3.5 w-3.5" /> My Profile
            </Button>
            <Button
              size="sm"
              variant={activeTab === "shift" ? "primary" : "outline"}
              onClick={() => {
                setActiveTab("shift");
                router.replace("/profile?tab=shift");
              }}
            >
              <Clock className="h-3.5 w-3.5" /> My Shift
            </Button>
          </div>
        }
      />

      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {feedback}
        </div>
      )}

      {activeTab === "profile" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[#C2410C]" />
                <h2 className="text-sm font-semibold">Employee Credentials</h2>
              </div>
              <StatusBadge tone="emerald">{user.role.replace("_", " ")}</StatusBadge>
            </div>
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <dt className="text-[#57534E]">Full Name</dt>
                <dd className="mt-0.5 font-semibold text-[#1C1917]">{user.name}</dd>
              </div>
              <div className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <dt className="text-[#57534E]">Employee ID</dt>
                <dd className="mt-0.5 font-mono font-semibold text-[#1C1917]">
                  {user.employeeCode ?? "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <dt className="text-[#57534E]">Email</dt>
                <dd className="mt-0.5 font-mono text-[#1C1917]">{user.email}</dd>
              </div>
              <div className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <dt className="text-[#57534E]">Assigned Section / Station</dt>
                <dd className="mt-0.5 font-semibold text-[#1C1917]">{user.section ?? "All Floor"}</dd>
              </div>
              <div className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <dt className="text-[#57534E]">Phone</dt>
                <dd className="mt-0.5 font-mono text-[#1C1917]">{user.phone ?? "Not set"}</dd>
              </div>
              <div className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <dt className="text-[#57534E]">POS Discount Cap</dt>
                <dd className="mt-0.5 font-mono text-[#1C1917]">{user.maxDiscountPct}%</dd>
              </div>
            </dl>
          </Card>

          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-[#C2410C]" />
                <h2 className="text-sm font-semibold">My Active Devices &amp; Sessions</h2>
              </div>
              <span className="font-mono text-xs text-[#57534E]">{devices.length} registered</span>
            </div>
            <div className="space-y-2.5">
              {devices.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#57534E]">No device records yet.</p>
              ) : (
                devices.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[#1C1917]">
                        {d.deviceName} · {d.platform}
                      </p>
                      <p className="font-mono text-[11px] text-[#57534E]">
                        Last active: {new Date(d.lastSeenAt).toLocaleString()}
                      </p>
                    </div>
                    {d.isRevoked ? (
                      <StatusBadge tone="rose">REVOKED</StatusBadge>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => revokeDevice(d.id)}
                      >
                        <Ban className="h-3 w-3" /> Sign Out Device
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Current Shift Status</h2>
                <p className="text-xs text-[#57534E]">Clock in or out for attendance tracking</p>
              </div>
              <StatusBadge tone={openShift ? "emerald" : "slate"}>
                {openShift ? "ON SHIFT" : "OFF DUTY"}
              </StatusBadge>
            </div>
            <div className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-4">
              {openShift ? (
                <p className="text-xs text-[#1C1917]">
                  Clocked in at{" "}
                  <span className="font-mono font-semibold">
                    {new Date(openShift.clockInAt).toLocaleTimeString()}
                  </span>
                </p>
              ) : (
                <p className="text-xs text-[#57534E]">You are not currently clocked in.</p>
              )}
              <Button
                className="mt-3"
                variant={openShift ? "outline" : "primary"}
                disabled={busy}
                onClick={toggleShiftClock}
              >
                <CheckCircle2 className="h-4 w-4" />
                {openShift ? "Clock Out Now" : "Clock In for Shift"}
              </Button>
            </div>

            <h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wider text-[#57534E]">
              Recent Attendance Logs
            </h3>
            <div className="space-y-2">
              {attendance.length === 0 ? (
                <p className="text-xs text-[#57534E]">No recent attendance entries.</p>
              ) : (
                attendance.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-lg border border-[#E7E5E4] px-3 py-2 text-xs"
                  >
                    <span className="font-mono">{new Date(a.clockInAt).toLocaleString()}</span>
                    <StatusBadge tone={a.clockOutAt ? "slate" : "emerald"}>
                      {a.clockOutAt
                        ? `Out ${new Date(a.clockOutAt).toLocaleTimeString()}`
                        : a.status}
                    </StatusBadge>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Scheduled Shifts</h2>
            <div className="space-y-2">
              {shifts.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#57534E]">
                  No weekly roster shifts published for your role yet.
                </p>
              ) : (
                shifts.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#1C1917]">
                        {DAY_NAMES[s.dayIndex] ?? `Day ${s.dayIndex + 1}`} · {s.staffName}
                      </p>
                      <p className="text-[#57534E]">{s.station ?? "Main Floor"}</p>
                    </div>
                    <span className="font-mono font-semibold text-[#C2410C]">
                      {s.startTime} – {s.endTime}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
