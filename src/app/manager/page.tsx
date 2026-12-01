import React, { Suspense } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  LayoutGrid,
  Users,
  AlertTriangle,
  MessageSquareWarning,
  Clock,
  ArrowRight,
  Tv,
  Package,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { Card, PageSkeleton, SectionHeader, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency } from "@/lib/format";

async function ManagerContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER", "MANAGER"]);
  const { tenantId, managerPermissions } = ctx;

  const [tenant, orders, tables, reservations, waitlistCount, ingredients, attendanceLogs, reviews] =
    await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId } }),
      prisma.order.findMany({
        where: { tenantId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
        include: { items: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.floorTable.findMany({ where: { tenantId, isActive: true }, orderBy: { code: "asc" } }),
      prisma.reservation.findMany({
        where: { tenantId, status: { in: ["CONFIRMED", "WAITING_CONFIRM", "SEATED", "HELD"] } },
        include: { floorTable: true },
        orderBy: { reservationAt: "asc" },
        take: 8,
      }),
      prisma.waitlistEntry.count({ where: { tenantId, status: { in: ["WAITING", "TABLE_OFFERED"] } } }),
      prisma.ingredient.findMany({ where: { tenantId } }),
      prisma.employeeAttendance.findMany({
        where: { tenantId, clockOutAt: null },
        include: { user: { select: { name: true, role: true, employeeCode: true } } },
        orderBy: { clockInAt: "desc" },
      }),
      prisma.reviewFeedback.findMany({
        where: { tenantId, routeStatus: "PRIVATE_ESCALATION" },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ]);

  if (!tenant) return null;

  const occupiedTables = tables.filter((t) => t.status !== "AVAILABLE" && t.status !== "RELEASED").length;
  const lowStock = ingredients.filter(
    (i) => i.parLevel > 0 && (i.currentStock / i.parLevel) * 100 < i.reorderThresholdPct,
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title={`${tenant.name} · Manager Operations Desk`}
        subtitle="Live service coordination, floor occupancy, staff attendance, kitchen queue, and guest escalations."
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/kds"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E5E4] bg-white px-3 py-1.5 text-xs font-medium hover:bg-stone-50"
            >
              <Tv className="h-3.5 w-3.5 text-[#C2410C]" /> Open KDS
            </Link>
            {managerPermissions.canManageStaff && (
              <Link
                href="/employees"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C2410C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#9A3412]"
              >
                <Users className="h-3.5 w-3.5" /> Employees &amp; Shifts
              </Link>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Live Orders</p>
          <p className="mt-1 font-mono text-2xl font-semibold">{orders.length}</p>
          <p className="mt-1 text-[11px] text-[#57534E]">Active in queue / KDS</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Floor Occupancy</p>
          <p className="mt-1 font-mono text-2xl font-semibold">
            {occupiedTables}/{tables.length}
          </p>
          <p className="mt-1 text-[11px] text-[#57534E]">{waitlistCount} party waitlist</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Staff Clocked In</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#047857]">{attendanceLogs.length}</p>
          <p className="mt-1 text-[11px] text-[#57534E]">Live shift attendance</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Low Stock Alerts</p>
          <p className={`mt-1 font-mono text-2xl font-semibold ${lowStock.length > 0 ? "text-rose-600" : ""}`}>
            {lowStock.length}
          </p>
          <p className="mt-1 text-[11px] text-[#57534E]">Below par threshold</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#57534E]">Open Complaints</p>
          <p className={`mt-1 font-mono text-2xl font-semibold ${reviews.length > 0 ? "text-amber-600" : ""}`}>
            {reviews.length}
          </p>
          <p className="mt-1 text-[11px] text-[#57534E]">Private escalations</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <ShoppingBag className="h-4 w-4 text-[#C2410C]" /> Active Service &amp; Kitchen Queue
            </h2>
            <Link href="/orders" className="inline-flex items-center gap-1 text-xs font-medium text-[#C2410C] hover:underline">
              All Orders <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {orders.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#57534E]">No active orders right now.</p>
          ) : (
            <div className="space-y-2.5">
              {orders.slice(0, 6).map((o) => (
                <div key={o.id} className="flex items-center justify-between rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 py-2.5">
                  <div>
                    <p className="text-xs font-semibold">
                      <span className="font-mono">{o.orderNumber}</span> · {o.customerName}
                    </p>
                    <p className="text-[11px] text-[#57534E]">
                      {o.channel} · {o.items.map((i) => `${i.quantity}× ${i.itemName}`).join(", ")}
                    </p>
                  </div>
                  <div className="text-right">
                    <StatusBadge tone={o.status === "READY" ? "emerald" : o.status === "NEW" ? "amber" : "terracotta"}>
                      {o.status}
                    </StatusBadge>
                    {managerPermissions.canViewRevenue && (
                      <p className="mt-1 font-mono text-xs font-medium">
                        {formatCurrency(o.total, tenant.currencySymbol)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Clock className="h-4 w-4 text-[#047857]" /> Live Staff Attendance
            </h2>
            {managerPermissions.canManageStaff && (
              <Link href="/roster" className="text-xs font-medium text-[#C2410C] hover:underline">
                Roster →
              </Link>
            )}
          </div>
          {attendanceLogs.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#57534E]">
              No active clock-ins yet. Staff can clock in from the top bar.
            </p>
          ) : (
            <div className="space-y-2">
              {attendanceLogs.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-lg border border-[#E7E5E4] px-3 py-2">
                  <div>
                    <p className="text-xs font-semibold">{a.user.name}</p>
                    <p className="font-mono text-[11px] text-[#57534E]">
                      {a.user.employeeCode ?? "—"} · {a.user.role}
                    </p>
                  </div>
                  <StatusBadge tone={a.status === "ON_BREAK" ? "amber" : "emerald"}>
                    {a.status.replace("_", " ")}
                  </StatusBadge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <LayoutGrid className="h-4 w-4 text-[#C2410C]" /> Upcoming Bookings
            </h3>
            <Link href="/reservations" className="text-xs text-[#C2410C] hover:underline">
              Floor →
            </Link>
          </div>
          <div className="space-y-2">
            {reservations.slice(0, 4).map((r) => (
              <div key={r.id} className="flex items-center justify-between text-xs">
                <span className="truncate font-medium">
                  {r.guestName} ({r.partySize}p)
                </span>
                <StatusBadge tone={r.status === "SEATED" ? "emerald" : "slate"}>
                  {r.floorTable?.code ?? "Auto"} · {r.status}
                </StatusBadge>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Package className="h-4 w-4 text-rose-600" /> Inventory Alerts
            </h3>
            <Link href="/inventory" className="text-xs text-[#C2410C] hover:underline">
              Stock →
            </Link>
          </div>
          {lowStock.length === 0 ? (
            <p className="text-xs text-[#57534E]">All tracked BOM ingredients are healthy.</p>
          ) : (
            <div className="space-y-2">
              {lowStock.slice(0, 4).map((i) => (
                <div key={i.id} className="flex items-center justify-between text-xs">
                  <span className="font-medium">{i.name}</span>
                  <span className="font-mono text-rose-600">
                    {i.currentStock} / {i.parLevel} {i.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <MessageSquareWarning className="h-4 w-4 text-amber-600" /> Private Escalations
            </h3>
            <Link href="/reviews" className="text-xs text-[#C2410C] hover:underline">
              Reviews →
            </Link>
          </div>
          {reviews.length === 0 ? (
            <p className="text-xs text-[#57534E]">Zero unresolved negative feedback items.</p>
          ) : (
            <div className="space-y-2">
              {reviews.slice(0, 3).map((rev) => (
                <div key={rev.id} className="rounded-lg bg-[#FAFAF9] p-2 text-xs">
                  <div className="flex items-center justify-between font-medium">
                    <span>{rev.guestName}</span>
                    <span className="text-amber-700">{rev.rating}★</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-[#57534E]">{rev.comment}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {!managerPermissions.canApprovePO && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Some executive actions (such as Supplier PO Approval or Refunds) are restricted to Owner approval by venue policy.
          </span>
        </div>
      )}
    </div>
  );
}

export default function ManagerPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <ManagerContent />
      </Suspense>
    </AppShell>
  );
}
