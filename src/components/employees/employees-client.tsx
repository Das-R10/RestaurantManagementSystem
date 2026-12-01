"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { UserRole } from "@prisma/client";
import { UserPlus, Shield, Smartphone, Clock, KeyRound, Ban, CheckCircle2 } from "lucide-react";
import { Button, Card, SectionHeader, StatusBadge } from "@/components/ui/primitives";
import type { ManagerPermissions } from "@/lib/rbac";

interface EmployeeRow {
  id: string;
  name: string;
  email: string;
  employeeCode: string | null;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  phone: string | null;
  section: string | null;
  maxDiscountPct: number;
  canMergeTables: boolean;
  canProcessRefunds: boolean;
  canReopenKds: boolean;
  branchIds: string[];
}

interface AttendanceRow {
  id: string;
  userId: string;
  userName: string;
  employeeCode: string | null;
  role: UserRole;
  status: string;
  clockInAt: string;
  clockOutAt: string | null;
  breakMinutes: number;
}

interface DeviceRow {
  id: string;
  userId: string;
  userName: string;
  employeeCode: string | null;
  deviceName: string;
  platform: string;
  roleView: UserRole;
  isRevoked: boolean;
  lastSeenAt: string;
}

function EmpTabSync({
  onTab,
}: {
  onTab: (next: "team" | "attendance" | "devices" | "policy" | "branches") => void;
}) {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  useEffect(() => {
    const id = setTimeout(() => {
      if (
        tabParam === "attendance" ||
        tabParam === "devices" ||
        tabParam === "policy" ||
        tabParam === "branches"
      ) {
        onTab(tabParam);
      } else {
        onTab("team");
      }
    }, 0);
    return () => clearTimeout(id);
  }, [tabParam, onTab]);
  return null;
}

export function EmployeesClient({
  actorRole,
  currentTenantId,
  authorizedBranches,
  managerPermissions: initialMgrPerms,
  employees,
  attendance,
  devices,
}: {
  actorRole: UserRole;
  currentTenantId: string;
  authorizedBranches: Array<{ id: string; name: string }>;
  managerPermissions: ManagerPermissions;
  employees: EmployeeRow[];
  attendance: AttendanceRow[];
  devices: DeviceRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"team" | "attendance" | "devices" | "policy" | "branches">("team");
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create form
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("demo1234");
  const [role, setRole] = useState<"MANAGER" | "WAITER" | "KITCHEN_STAFF" | "HOST">("WAITER");
  const [employeeCode, setEmployeeCode] = useState("");
  const [phone, setPhone] = useState("");
  const [section, setSection] = useState("INDOOR");
  const [maxDiscountPct, setMaxDiscountPct] = useState(5);
  const [canMergeTables, setCanMergeTables] = useState(false);
  const [canProcessRefunds, setCanProcessRefunds] = useState(false);
  const [canReopenKds, setCanReopenKds] = useState(false);
  const [selectedBranches, setSelectedBranches] = useState<string[]>([currentTenantId]);

  const [mgrPerms, setMgrPerms] = useState<ManagerPermissions>(initialMgrPerms);

  async function createEmployee(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_EMPLOYEE",
          name,
          email,
          password,
          role,
          employeeCode: employeeCode || undefined,
          phone: phone || undefined,
          section: section || undefined,
          maxDiscountPct,
          canMergeTables,
          canProcessRefunds,
          canReopenKds,
          branchIds: selectedBranches,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; data?: { employeeCode?: string } };
      if (!json.ok) {
        setFeedback(json.error ?? "Failed to create employee");
        return;
      }
      setFeedback(`Employee created with ID ${json.data?.employeeCode ?? "assigned"}.`);
      setShowCreate(false);
      setName("");
      setEmail("");
      setEmployeeCode("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(userId: string, currentActive: boolean) {
    setBusy(true);
    try {
      await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "TOGGLE_ACTIVE", userId, isActive: !currentActive }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function issueReset(userId: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ISSUE_RESET_TOKEN", userId }),
      });
      const json = (await res.json()) as { ok: boolean; data?: { resetToken: string; identifier: string } };
      if (json.ok && json.data) {
        setFeedback(`Password reset token for ${json.data.identifier}: ${json.data.resetToken}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function revokeDevice(deviceId: string) {
    setBusy(true);
    try {
      await fetch("/api/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REVOKE_DEVICE", deviceId }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function saveManagerPermissions() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "UPDATE_MANAGER_PERMISSIONS", permissions: mgrPerms }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      setFeedback(json.ok ? "Manager workspace permissions updated." : json.error ?? "Failed");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <EmpTabSync onTab={setTab} />
      </Suspense>
      <SectionHeader
        title="Employees, Roles & Device Access"
        subtitle="Manage staff credentials, employee IDs, multi-branch assignments, attendance clock-ins, and active sessions."
        action={
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <UserPlus className="h-4 w-4" /> Add Employee
          </Button>
        }
      />

      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 font-mono text-xs text-emerald-900">
          {feedback}
        </div>
      )}

      {showCreate && (
        <Card className="p-5">
          <h2 className="mb-4 text-sm font-semibold">Provision New Employee Account</h2>
          <form onSubmit={createEmployee} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <input
              required
              placeholder="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-9 rounded-lg border border-[#E7E5E4] px-3 text-sm"
            />
            <input
              required
              type="email"
              placeholder="Work Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-9 rounded-lg border border-[#E7E5E4] px-3 text-sm"
            />
            <input
              required
              minLength={6}
              type="password"
              placeholder="Initial Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-9 rounded-lg border border-[#E7E5E4] px-3 text-sm"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as typeof role)}
              className="h-9 rounded-lg border border-[#E7E5E4] px-3 text-sm"
            >
              <option value="WAITER">WAITER (Mobile POS)</option>
              <option value="HOST">HOST (Reception)</option>
              <option value="KITCHEN_STAFF">KITCHEN_STAFF (KDS)</option>
              <option value="MANAGER">MANAGER (Operations)</option>
            </select>
            <input
              placeholder="Employee ID (e.g. EMP-010, auto if empty)"
              value={employeeCode}
              onChange={(e) => setEmployeeCode(e.target.value)}
              className="h-9 rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs"
            />
            <input
              placeholder="Section (e.g. INDOOR / PATIO)"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="h-9 rounded-lg border border-[#E7E5E4] px-3 text-sm"
            />
            <input
              placeholder="Phone (+91...)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-9 rounded-lg border border-[#E7E5E4] px-3 text-sm"
            />
            <div className="flex items-center gap-2 text-xs">
              <span>Max Discount %:</span>
              <input
                type="number"
                min={0}
                max={50}
                value={maxDiscountPct}
                onChange={(e) => setMaxDiscountPct(Number(e.target.value))}
                className="h-9 w-20 rounded-lg border border-[#E7E5E4] px-2 font-mono"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={canMergeTables} onChange={(e) => setCanMergeTables(e.target.checked)} />
                Merge Tables
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={canProcessRefunds} onChange={(e) => setCanProcessRefunds(e.target.checked)} />
                Refunds
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={canReopenKds} onChange={(e) => setCanReopenKds(e.target.checked)} />
                Reopen KDS
              </label>
            </div>
            {authorizedBranches.length > 1 && (
              <div className="md:col-span-3 flex flex-wrap items-center gap-3 text-xs">
                <span className="font-medium">Authorized Branches:</span>
                {authorizedBranches.map((b) => (
                  <label key={b.id} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={selectedBranches.includes(b.id)}
                      onChange={(e) =>
                        setSelectedBranches((prev) =>
                          e.target.checked ? [...prev, b.id] : prev.filter((id) => id !== b.id),
                        )
                      }
                    />
                    {b.name}
                  </label>
                ))}
              </div>
            )}
            <div className="md:col-span-3 flex gap-2">
              <Button type="submit" disabled={busy}>
                Create Employee
              </Button>
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#E7E5E4] pb-2">
        {(
          [
            ["team", "Team Directory", Shield],
            ["attendance", "Attendance Log", Clock],
            ["devices", "Active Devices", Smartphone],
            ...(actorRole === "OWNER" || actorRole === "SUPER_ADMIN"
              ? [
                  ["policy", "Manager Permissions", CheckCircle2],
                  ["branches", "Branches", KeyRound],
                ]
              : []),
          ] as Array<[typeof tab, string, React.ComponentType<{ className?: string }>]>
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              tab === id ? "bg-[#1C1917] text-white" : "bg-white text-[#57534E] border border-[#E7E5E4]"
            }`}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {tab === "team" && (
        <Card className="divide-y divide-[#E7E5E4]">
          {employees.map((emp) => (
            <div key={emp.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{emp.name}</span>
                  <StatusBadge tone={emp.isActive ? "emerald" : "rose"}>
                    {emp.isActive ? "ACTIVE" : "DISABLED"}
                  </StatusBadge>
                  <StatusBadge tone="slate">{emp.role}</StatusBadge>
                  {emp.employeeCode && (
                    <span className="rounded bg-stone-100 px-2 py-0.5 font-mono text-[11px] font-semibold">
                      {emp.employeeCode}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#57534E]">
                  {emp.email}
                  {emp.section ? ` · Section: ${emp.section}` : ""}
                  {emp.maxDiscountPct > 0 ? ` · Max Discount: ${emp.maxDiscountPct}%` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => issueReset(emp.id)}>
                  <KeyRound className="h-3.5 w-3.5" /> Reset Token
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || emp.role === "OWNER" || emp.role === "SUPER_ADMIN"}
                  onClick={() => toggleActive(emp.id, emp.isActive)}
                >
                  <Ban className="h-3.5 w-3.5" /> {emp.isActive ? "Deactivate" : "Activate"}
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {tab === "attendance" && (
        <Card className="divide-y divide-[#E7E5E4]">
          {attendance.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#57534E]">No attendance clock-ins logged yet.</p>
          ) : (
            attendance.map((a) => (
              <div key={a.id} className="flex items-center justify-between px-5 py-3 text-xs">
                <div>
                  <p className="font-semibold">
                    {a.userName} <span className="font-mono text-[#57534E]">({a.employeeCode ?? a.role})</span>
                  </p>
                  <p className="font-mono text-[11px] text-[#57534E]">
                    In: {new Date(a.clockInAt).toLocaleString()}
                    {a.clockOutAt ? ` · Out: ${new Date(a.clockOutAt).toLocaleString()}` : ""}
                  </p>
                </div>
                <StatusBadge tone={a.clockOutAt ? "slate" : "emerald"}>{a.status}</StatusBadge>
              </div>
            ))
          )}
        </Card>
      )}

      {tab === "devices" && (
        <Card className="divide-y divide-[#E7E5E4]">
          {devices.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#57534E]">No active terminal sessions recorded.</p>
          ) : (
            devices.map((d) => (
              <div key={d.id} className="flex items-center justify-between px-5 py-3 text-xs">
                <div>
                  <p className="font-semibold">
                    {d.deviceName} · {d.userName}
                  </p>
                  <p className="font-mono text-[11px] text-[#57534E]">
                    {d.platform} · View: {d.roleView} · Last active: {new Date(d.lastSeenAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={d.isRevoked ? "rose" : "emerald"}>
                    {d.isRevoked ? "REVOKED" : "TRUSTED"}
                  </StatusBadge>
                  {!d.isRevoked && (
                    <Button size="sm" variant="outline" onClick={() => revokeDevice(d.id)}>
                      Revoke Session
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </Card>
      )}

      {tab === "policy" && (actorRole === "OWNER" || actorRole === "SUPER_ADMIN") && (
        <Card className="p-5 space-y-4">
          <h2 className="text-sm font-semibold">Manager Role Permissions</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(
              [
                ["canViewRevenue", "View Revenue & Morning Brief Financials"],
                ["canApprovePO", "Approve Supplier Purchase Orders"],
                ["canApprovePromos", "Approve & Send Regulars Promo Campaigns"],
                ["canManageStaff", "Create Staff Accounts & Manage Attendance"],
                ["canManageSettings", "Edit Floor Plan, AI & Integration Settings"],
                ["canIssueRefunds", "Process Order Refunds & Bill Overrides"],
                ["canEditMenu", "Edit Menu Items & Recipe BOM"],
                ["canViewReports", "View Operational Reports"],
              ] as Array<[keyof ManagerPermissions, string]>
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between rounded-lg border border-[#E7E5E4] px-3.5 py-2.5 text-xs"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={mgrPerms[key]}
                  onChange={(e) => setMgrPerms((prev) => ({ ...prev, [key]: e.target.checked }))}
                />
              </label>
            ))}
          </div>
          <Button onClick={saveManagerPermissions} disabled={busy}>
            Save Manager Policy
          </Button>
        </Card>
      )}

      {tab === "branches" && (
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold">Authorized Restaurant Branches</h2>
          <p className="text-xs text-[#57534E]">
            Active branch count: <span className="font-mono font-semibold">{authorizedBranches.length}</span>.
            Assign multi-branch employees using the Team Directory or Create Employee form.
          </p>
          <div className="divide-y divide-[#E7E5E4]">
            {authorizedBranches.map((b) => (
              <div key={b.id} className="flex items-center justify-between py-3 text-xs">
                <span className="font-semibold text-[#1C1917]">{b.name}</span>
                <StatusBadge tone={b.id === currentTenantId ? "emerald" : "slate"}>
                  {b.id === currentTenantId ? "CURRENT BRANCH" : "AUTHORIZED"}
                </StatusBadge>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
