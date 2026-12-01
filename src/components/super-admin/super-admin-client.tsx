"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  PlusCircle,
  Power,
  ArrowRightLeft,
  CreditCard,
  BarChart3,
  Plug,
  Terminal,
  LifeBuoy,
  Settings,
} from "lucide-react";
import { Button, Card, SectionHeader, StatusBadge } from "@/components/ui/primitives";

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  venueType: string;
  currency: string;
  currencySymbol: string;
  timezone: string;
  isActive: boolean;
  autopilotEnabled: boolean;
  whatsappMode: string;
  usersCount: number;
  ordersCount: number;
  reservationsCount: number;
  tablesCount: number;
  actionsCount: number;
}

type SuperAdminView =
  | "dashboard"
  | "tenants"
  | "management"
  | "subscriptions"
  | "analytics"
  | "integrations"
  | "logs"
  | "support"
  | "settings";

function SuperAdminViewSync({ onView }: { onView: (v: SuperAdminView) => void }) {
  const searchParams = useSearchParams();
  const view = searchParams.get("view") as SuperAdminView | null;
  useEffect(() => {
    const id = setTimeout(() => {
      onView(view ?? "dashboard");
    }, 0);
    return () => clearTimeout(id);
  }, [view, onView]);
  return null;
}

export function SuperAdminClient({ tenants }: { tenants: TenantRow[] }) {
  const router = useRouter();
  const [view, setView] = useState<SuperAdminView>("dashboard");
  const [busyId, setBusyId] = useState<string | null>(null);

  async function toggleTenantStatus(tenantId: string, currentActive: boolean) {
    setBusyId(tenantId);
    try {
      await fetch("/api/super-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "TOGGLE_TENANT_ACTIVE",
          tenantId,
          isActive: !currentActive,
        }),
      });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function switchIntoTenant(tenantId: string) {
    setBusyId(tenantId);
    try {
      await fetch("/api/auth/switch-tenant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId }),
      });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  const totalOrders = tenants.reduce((s, t) => s + t.ordersCount, 0);
  const totalReservations = tenants.reduce((s, t) => s + t.reservationsCount, 0);
  const totalUsers = tenants.reduce((s, t) => s + t.usersCount, 0);
  const activeCount = tenants.reduce((s, t) => s + (t.isActive ? 1 : 0), 0);

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <SuperAdminViewSync onView={setView} />
      </Suspense>

      <SectionHeader
        title="TableOps AI · SaaS Operator Console"
        subtitle="Manage multi-tenant hospitality accounts, subscriptions, integration health, and platform telemetry."
        action={
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C2410C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#9A3412]"
          >
            <PlusCircle className="h-3.5 w-3.5" /> Provision New Tenant
          </Link>
        }
      />

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["dashboard", "SaaS Dashboard"],
            ["tenants", "All Restaurants / Tenants"],
            ["management", "Tenant Management"],
            ["subscriptions", "Subscriptions"],
            ["analytics", "Platform Analytics"],
            ["integrations", "Integration Health"],
            ["logs", "System Logs"],
            ["support", "Support"],
            ["settings", "Platform Settings"],
          ] as Array<[SuperAdminView, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => {
              setView(key);
              router.replace(key === "dashboard" ? "/super-admin" : `/super-admin?view=${key}`);
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
              view === key
                ? "bg-[#1C1917] text-white"
                : "border border-[#E7E5E4] bg-white text-[#57534E] hover:border-stone-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Active Tenants</p>
          <p className="mt-1 font-mono text-2xl font-semibold">
            {activeCount} / {tenants.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Total Staff &amp; Owner Seats</p>
          <p className="mt-1 font-mono text-2xl font-semibold">{totalUsers}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Platform Orders</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#047857]">{totalOrders}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Reservations Logged</p>
          <p className="mt-1 font-mono text-2xl font-semibold">{totalReservations}</p>
        </Card>
      </div>

      {(view === "dashboard" || view === "tenants" || view === "management") && (
        <Card className="overflow-hidden">
          <div className="border-b border-[#E7E5E4] px-5 py-3.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Building2 className="h-4 w-4 text-[#C2410C]" />
              {view === "management" ? "Tenant Lifecycle & Access Control" : "Tenant Directory"}
            </h2>
          </div>
          <div className="divide-y divide-[#E7E5E4]">
            {tenants.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{t.name}</span>
                    <StatusBadge tone={t.isActive ? "emerald" : "rose"}>
                      {t.isActive ? "ACTIVE" : "SUSPENDED"}
                    </StatusBadge>
                    <StatusBadge tone="slate">{t.venueType}</StatusBadge>
                    <StatusBadge tone="amber">{t.whatsappMode}</StatusBadge>
                  </div>
                  <p className="font-mono text-xs text-[#57534E]">
                    /{t.slug} · {t.currency} ({t.currencySymbol}) · {t.timezone}
                  </p>
                  <p className="text-xs text-[#57534E]">
                    {t.usersCount} users · {t.tablesCount} tables · {t.reservationsCount} reservations · {t.ordersCount} orders
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === t.id}
                    onClick={() => switchIntoTenant(t.id)}
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" /> Set Active Context
                  </Button>
                  <Button
                    size="sm"
                    variant={t.isActive ? "outline" : "primary"}
                    disabled={busyId === t.id}
                    onClick={() => toggleTenantStatus(t.id, t.isActive)}
                  >
                    <Power className="h-3.5 w-3.5" /> {t.isActive ? "Suspend" : "Activate"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {view === "subscriptions" && (
        <Card className="p-5 space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <CreditCard className="h-4 w-4 text-[#C2410C]" /> Subscription Plans &amp; Billing Status
          </h2>
          <div className="divide-y divide-[#E7E5E4]">
            {tenants.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-3 text-xs">
                <div>
                  <p className="font-semibold">{t.name}</p>
                  <p className="font-mono text-[#57534E]">
                    Plan: Growth OS · {t.usersCount} active seats
                  </p>
                </div>
                <StatusBadge tone={t.isActive ? "emerald" : "rose"}>
                  {t.isActive ? "GOOD STANDING" : "PAUSED"}
                </StatusBadge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {view === "analytics" && (
        <Card className="p-5 space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <BarChart3 className="h-4 w-4 text-[#C2410C]" /> Cross-Tenant Throughput Analytics
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {tenants.map((t) => (
              <div key={t.id} className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-4 text-xs">
                <p className="font-semibold">{t.name}</p>
                <p className="mt-1 font-mono text-[#57534E]">
                  Orders: {t.ordersCount} · Bookings: {t.reservationsCount} · Pending Alerts: {t.actionsCount}
                </p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {view === "integrations" && (
        <Card className="p-5 space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Plug className="h-4 w-4 text-[#C2410C]" /> Integration Health &amp; Channels
          </h2>
          <div className="divide-y divide-[#E7E5E4]">
            {tenants.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-3 text-xs">
                <span>{t.name} · WhatsApp Mode ({t.whatsappMode})</span>
                <StatusBadge tone={t.autopilotEnabled ? "emerald" : "amber"}>
                  Autopilot {t.autopilotEnabled ? "ONLINE" : "PAUSED"}
                </StatusBadge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {view === "logs" && (
        <Card className="p-5 space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Terminal className="h-4 w-4 text-[#C2410C]" /> Platform Event &amp; Action Queue Summary
          </h2>
          {tenants.map((t) => (
            <div key={t.id} className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 py-2 font-mono text-xs">
              [{t.slug}] pending_actions={t.actionsCount} orders={t.ordersCount} status={t.isActive ? "UP" : "SUSPENDED"}
            </div>
          ))}
        </Card>
      )}

      {view === "support" && (
        <Card className="p-5 space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <LifeBuoy className="h-4 w-4 text-[#C2410C]" /> Tenant Support Escalations
          </h2>
          <p className="text-xs text-[#57534E]">
            Use the Switch Branch dropdown in the sidebar to inspect an authorized restaurant tenant&apos;s workspace directly.
          </p>
        </Card>
      )}

      {view === "settings" && (
        <Card className="p-5 space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Settings className="h-4 w-4 text-[#C2410C]" /> SaaS Platform Defaults
          </h2>
          <p className="text-xs text-[#57534E]">
            PostgreSQL Outbox SSE enabled · Signed QR HMAC verification active · Role-based RBAC enforced on all routes.
          </p>
        </Card>
      )}
    </div>
  );
}
