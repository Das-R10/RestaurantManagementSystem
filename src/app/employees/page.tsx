import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { EmployeesClient } from "@/components/employees/employees-client";

async function EmployeesContent() {
  const ctx = await requirePageAuth(["SUPER_ADMIN", "OWNER", "MANAGER"], "canManageStaff");
  const { tenantId } = ctx;

  const [directUsers, memberships, attendance, devices] = await Promise.all([
    prisma.user.findMany({
      where: { tenantId },
      include: {
        profile: true,
        memberships: { where: { isActive: true }, select: { tenantId: true, role: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.tenantMembership.findMany({
      where: { tenantId },
      include: {
        user: {
          include: { profile: true },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.employeeAttendance.findMany({
      where: { tenantId },
      include: { user: { select: { id: true, name: true, role: true, employeeCode: true } } },
      orderBy: { clockInAt: "desc" },
      take: 40,
    }),
    prisma.deviceRegistration.findMany({
      where: { tenantId },
      include: { user: { select: { id: true, name: true, role: true, employeeCode: true } } },
      orderBy: { lastSeenAt: "desc" },
      take: 30,
    }),
  ]);

  const userMap = new Map<string, (typeof directUsers)[number]>();
  for (const u of directUsers) userMap.set(u.id, u);
  for (const m of memberships) {
    if (!userMap.has(m.userId)) {
      userMap.set(m.userId, {
        ...m.user,
        memberships: [{ tenantId: m.tenantId, role: m.role }],
      });
    }
  }

  const allowedBranchSet = new Set(ctx.authorizedBranches.map((b) => b.id));

  return (
    <EmployeesClient
      actorRole={ctx.role}
      currentTenantId={tenantId}
      authorizedBranches={ctx.authorizedBranches}
      managerPermissions={ctx.managerPermissions}
      employees={Array.from(userMap.values())
        .filter((u) => {
          if (ctx.role === "SUPER_ADMIN") return true;
          const membershipRole = u.memberships.find((m) => m.tenantId === tenantId)?.role;
          return u.role !== "SUPER_ADMIN" && membershipRole !== "SUPER_ADMIN";
        })
        .map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          employeeCode: u.employeeCode,
          role: u.memberships.find((m) => m.tenantId === tenantId)?.role ?? u.role,
          isActive: u.isActive,
          lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
          phone: u.profile?.phone ?? null,
          section: u.profile?.section ?? null,
          maxDiscountPct: u.profile?.maxDiscountPct ?? 0,
          canMergeTables: u.profile?.canMergeTables ?? false,
          canProcessRefunds: u.profile?.canProcessRefunds ?? false,
          canReopenKds: u.profile?.canReopenKds ?? false,
          branchIds:
            ctx.role === "SUPER_ADMIN"
              ? u.memberships.map((m) => m.tenantId)
              : u.memberships.filter((m) => allowedBranchSet.has(m.tenantId)).map((m) => m.tenantId),
        }))}
      attendance={attendance.map((a) => ({
        id: a.id,
        userId: a.userId,
        userName: a.user.name,
        employeeCode: a.user.employeeCode,
        role: a.user.role,
        status: a.status,
        clockInAt: a.clockInAt.toISOString(),
        clockOutAt: a.clockOutAt?.toISOString() ?? null,
        breakMinutes: a.breakMinutes,
      }))}
      devices={devices.map((d) => ({
        id: d.id,
        userId: d.userId,
        userName: d.user.name,
        employeeCode: d.user.employeeCode,
        deviceName: d.deviceName,
        platform: d.platform,
        roleView: d.roleView,
        isRevoked: d.isRevoked,
        lastSeenAt: d.lastSeenAt.toISOString(),
      }))}
    />
  );
}

export default function EmployeesPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <EmployeesContent />
      </Suspense>
    </AppShell>
  );
}
