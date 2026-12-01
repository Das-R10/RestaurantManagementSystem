import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShellClient } from "@/components/shell/app-shell-client";
import { PageSkeleton } from "@/components/ui/primitives";
import { EXECUTIVE_ROLES } from "@/lib/rbac";

async function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  const ctx = await requirePageAuth();

  const isExecutive = EXECUTIVE_ROLES.includes(ctx.role);

  const [activeTenant, settings, pendingActions, openAttendance] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: ctx.tenantId },
      select: { id: true, name: true, slug: true, currencySymbol: true },
    }),
    prisma.tenantSettings.findUnique({
      where: { tenantId: ctx.tenantId },
      select: { autopilotEnabled: true },
    }),
    isExecutive
      ? prisma.actionItem.findMany({
          where: { tenantId: ctx.tenantId, status: "PENDING" },
          select: { id: true, title: true, category: true },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    prisma.employeeAttendance.findFirst({
      where: { tenantId: ctx.tenantId, userId: ctx.userId, clockOutAt: null },
      select: { id: true, status: true, clockInAt: true },
      orderBy: { clockInAt: "desc" },
    }),
  ]);

  if (!activeTenant) {
    return <div className="p-8 text-sm text-rose-600">Active tenant record not found.</div>;
  }

  return (
    <AppShellClient
      user={{
        name: ctx.session.name,
        email: ctx.session.email,
        role: ctx.role,
        employeeCode: ctx.employeeCode,
      }}
      activeTenant={activeTenant}
      allTenants={ctx.authorizedBranches}
      managerPermissions={ctx.managerPermissions}
      autopilotEnabled={settings?.autopilotEnabled ?? true}
      pendingActionCount={pendingActions.length}
      pendingActionsPreview={pendingActions.slice(0, 4)}
      initialAttendanceStatus={openAttendance?.status ?? null}
    >
      {children}
    </AppShellClient>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}
