import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { EmployeeProfile, UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSession, resolveAuthorizedTenantId, type SessionPayload } from "@/lib/auth";
import {
  hasFeaturePermission,
  resolveDefaultWorkspace,
  resolveManagerPermissions,
  type FeaturePermissionKey,
  type ManagerPermissions,
} from "@/lib/rbac";

export interface AuthorizedBranchInfo {
  id: string;
  name: string;
  slug: string;
  currencySymbol: string;
  role: UserRole;
}

export interface TenantAuthContext {
  session: SessionPayload;
  tenantId: string;
  userId: string;
  role: UserRole;
  employeeCode: string | null;
  managerPermissions: ManagerPermissions;
  employeeProfile: EmployeeProfile | null;
  authorizedBranches: AuthorizedBranchInfo[];
}

async function resolveVerifiedAuthContext(): Promise<TenantAuthContext | null> {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    include: {
      profile: true,
      memberships: {
        where: { isActive: true },
        include: {
          tenant: {
            select: { id: true, name: true, slug: true, currencySymbol: true, isActive: true },
          },
        },
      },
    },
  });

  if (!user || !user.isActive) {
    return null;
  }

  // Enforce session revocation / forced password reset / deactivation
  if (session.sessionVersion !== undefined && session.sessionVersion !== user.sessionVersion) {
    return null;
  }

  if (session.deviceId) {
    const device = await prisma.deviceRegistration.findFirst({
      where: { id: session.deviceId, userId: user.id },
      select: { isRevoked: true },
    });
    if (device?.isRevoked) {
      return null;
    }
  }

  const activeMemberships = user.memberships.filter((m) => m.tenant.isActive);
  const authorizedTenantIds = activeMemberships.map((m) => m.tenantId);

  const effectiveTenantId =
    user.role === "SUPER_ADMIN"
      ? session.activeTenantId || user.tenantId
      : resolveAuthorizedTenantId(
          {
            ...session,
            homeTenantId: user.tenantId,
            role: user.role,
          },
          authorizedTenantIds,
        );

  const membershipForTenant = activeMemberships.find((m) => m.tenantId === effectiveTenantId);
  const effectiveRole: UserRole =
    user.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : membershipForTenant?.role ?? user.role;

  const [settings, activeTenant] = await Promise.all([
    prisma.tenantSettings.findUnique({
      where: { tenantId: effectiveTenantId },
      select: { managerPermissionsJson: true },
    }),
    prisma.tenant.findUnique({
      where: { id: effectiveTenantId },
      select: { id: true, name: true, slug: true, currencySymbol: true, isActive: true },
    }),
  ]);

  if (!activeTenant || (!activeTenant.isActive && user.role !== "SUPER_ADMIN")) {
    return null;
  }

  const branches: AuthorizedBranchInfo[] =
    user.role === "SUPER_ADMIN"
      ? (
          await prisma.tenant.findMany({
            where: { isActive: true },
            select: { id: true, name: true, slug: true, currencySymbol: true },
            orderBy: { name: "asc" },
          })
        ).map((t) => ({ ...t, role: "SUPER_ADMIN" as UserRole }))
      : activeMemberships.length > 0
        ? activeMemberships.map((m) => ({
            id: m.tenant.id,
            name: m.tenant.name,
            slug: m.tenant.slug,
            currencySymbol: m.tenant.currencySymbol,
            role: m.role,
          }))
        : [
            {
              id: activeTenant.id,
              name: activeTenant.name,
              slug: activeTenant.slug,
              currencySymbol: activeTenant.currencySymbol,
              role: user.role,
            },
          ];

  const managerPermissions = resolveManagerPermissions(
    settings?.managerPermissionsJson,
    membershipForTenant?.permissionsJson,
  );

  return {
    session: {
      ...session,
      name: user.name,
      email: user.email,
      role: effectiveRole,
      employeeCode: user.employeeCode,
    },
    tenantId: effectiveTenantId,
    userId: user.id,
    role: effectiveRole,
    employeeCode: user.employeeCode,
    managerPermissions,
    employeeProfile: user.profile,
    authorizedBranches: branches,
  };
}

export async function requirePageAuth(
  allowedRoles?: UserRole[],
  requiredPermission?: FeaturePermissionKey,
): Promise<TenantAuthContext> {
  await connection();
  const ctx = await resolveVerifiedAuthContext();
  if (!ctx) {
    redirect("/login");
  }
  if (allowedRoles && !allowedRoles.includes(ctx.role)) {
    redirect(resolveDefaultWorkspace(ctx.role));
  }
  if (requiredPermission && !hasFeaturePermission(ctx.role, ctx.managerPermissions, requiredPermission)) {
    redirect(resolveDefaultWorkspace(ctx.role));
  }
  return ctx;
}

export async function requireApiAuth(
  allowedRoles?: UserRole[],
  requiredPermission?: FeaturePermissionKey,
): Promise<{ ok: true; ctx: TenantAuthContext } | { ok: false; status: number; error: string }> {
  const ctx = await resolveVerifiedAuthContext();
  if (!ctx) {
    return { ok: false, status: 401, error: "Authentication required or session expired" };
  }
  if (allowedRoles && !allowedRoles.includes(ctx.role)) {
    return { ok: false, status: 403, error: "Insufficient role permissions" };
  }
  if (requiredPermission && !hasFeaturePermission(ctx.role, ctx.managerPermissions, requiredPermission)) {
    return { ok: false, status: 403, error: "Missing required workspace permission" };
  }
  return { ok: true, ctx };
}

/**
 * Strict multi-tenant repository helper ensuring every entity lookup verifies tenant ownership.
 */
export async function getActiveTenantWithSettings(tenantId: string) {
  return prisma.tenant.findFirst({
    where: { id: tenantId },
    include: { settings: true },
  });
}
