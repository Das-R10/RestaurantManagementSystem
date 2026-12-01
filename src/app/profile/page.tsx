import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { ProfileClient } from "@/components/profile/profile-client";

async function ProfileContent() {
  const ctx = await requirePageAuth();
  const [tenant, attendance, devices, rosterShifts] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: ctx.tenantId }, select: { name: true } }),
    prisma.employeeAttendance.findMany({
      where: { tenantId: ctx.tenantId, userId: ctx.userId },
      orderBy: { clockInAt: "desc" },
      take: 15,
    }),
    prisma.deviceRegistration.findMany({
      where: { tenantId: ctx.tenantId, userId: ctx.userId },
      orderBy: { lastSeenAt: "desc" },
      take: 15,
    }),
    prisma.shift.findMany({
      where: { tenantId: ctx.tenantId },
      include: { staffMember: { select: { name: true, role: true } } },
      orderBy: [{ dayIndex: "asc" }, { startTime: "asc" }],
      take: 30,
    }),
  ]);

  const roleHint = ctx.role.toLowerCase();
  const myShifts = rosterShifts.filter(
    (s) =>
      s.staffMember.name.toLowerCase().includes(ctx.session.name.split(" ")[0].toLowerCase()) ||
      s.staffMember.role.toLowerCase().includes(roleHint.replace("_staff", "")),
  );

  return (
    <ProfileClient
      user={{
        id: ctx.userId,
        name: ctx.session.name,
        email: ctx.session.email,
        role: ctx.role,
        employeeCode: ctx.employeeCode ?? null,
        tenantName: tenant?.name ?? "Active Branch",
        section: ctx.employeeProfile?.section ?? null,
        phone: ctx.employeeProfile?.phone ?? null,
        maxDiscountPct: ctx.employeeProfile?.maxDiscountPct ?? 0,
        canMergeTables: Boolean(ctx.employeeProfile?.canMergeTables),
        canProcessRefunds: Boolean(ctx.employeeProfile?.canProcessRefunds),
        canReopenKds: Boolean(ctx.employeeProfile?.canReopenKds),
      }}
      attendance={attendance.map((a) => ({
        id: a.id,
        status: a.status,
        clockInAt: a.clockInAt.toISOString(),
        clockOutAt: a.clockOutAt?.toISOString() ?? null,
        breakMinutes: a.breakMinutes,
      }))}
      shifts={(myShifts.length > 0 ? myShifts : rosterShifts.slice(0, 6)).map((s) => ({
        id: s.id,
        dayIndex: s.dayIndex,
        startTime: s.startTime,
        endTime: s.endTime,
        station: `${s.staffMember.role} · ${s.status}`,
        staffName: s.staffMember.name,
      }))}
      devices={devices.map((d) => ({
        id: d.id,
        deviceName: d.deviceName,
        platform: d.platform,
        roleView: d.roleView,
        isRevoked: d.isRevoked,
        lastSeenAt: d.lastSeenAt.toISOString(),
      }))}
    />
  );
}

export default function ProfilePage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <ProfileContent />
      </Suspense>
    </AppShell>
  );
}
