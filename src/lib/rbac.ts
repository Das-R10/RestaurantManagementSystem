import type { UserRole } from "@prisma/client";

export interface ManagerPermissions {
  canViewRevenue: boolean;
  canApprovePO: boolean;
  canApprovePromos: boolean;
  canManageStaff: boolean;
  canManageSettings: boolean;
  canIssueRefunds: boolean;
  canEditMenu: boolean;
  canViewReports: boolean;
}

export const DEFAULT_MANAGER_PERMISSIONS: ManagerPermissions = {
  canViewRevenue: true,
  canApprovePO: true,
  canApprovePromos: true,
  canManageStaff: true,
  canManageSettings: true,
  canIssueRefunds: false,
  canEditMenu: true,
  canViewReports: true,
};

export type FeaturePermissionKey = keyof ManagerPermissions | "SUPER_ADMIN_ONLY" | "OWNER_ONLY";

export function resolveManagerPermissions(
  tenantSettingsJson: unknown,
  membershipJson?: unknown,
): ManagerPermissions {
  const base =
    tenantSettingsJson && typeof tenantSettingsJson === "object"
      ? (tenantSettingsJson as Partial<ManagerPermissions>)
      : {};
  const override =
    membershipJson && typeof membershipJson === "object"
      ? (membershipJson as Partial<ManagerPermissions>)
      : {};

  return {
    canViewRevenue: override.canViewRevenue ?? base.canViewRevenue ?? DEFAULT_MANAGER_PERMISSIONS.canViewRevenue,
    canApprovePO: override.canApprovePO ?? base.canApprovePO ?? DEFAULT_MANAGER_PERMISSIONS.canApprovePO,
    canApprovePromos:
      override.canApprovePromos ?? base.canApprovePromos ?? DEFAULT_MANAGER_PERMISSIONS.canApprovePromos,
    canManageStaff: override.canManageStaff ?? base.canManageStaff ?? DEFAULT_MANAGER_PERMISSIONS.canManageStaff,
    canManageSettings:
      override.canManageSettings ?? base.canManageSettings ?? DEFAULT_MANAGER_PERMISSIONS.canManageSettings,
    canIssueRefunds:
      override.canIssueRefunds ?? base.canIssueRefunds ?? DEFAULT_MANAGER_PERMISSIONS.canIssueRefunds,
    canEditMenu: override.canEditMenu ?? base.canEditMenu ?? DEFAULT_MANAGER_PERMISSIONS.canEditMenu,
    canViewReports: override.canViewReports ?? base.canViewReports ?? DEFAULT_MANAGER_PERMISSIONS.canViewReports,
  };
}

export function resolveDefaultWorkspace(role: UserRole): string {
  switch (role) {
    case "SUPER_ADMIN":
      return "/super-admin";
    case "OWNER":
      return "/";
    case "MANAGER":
      return "/manager";
    case "WAITER":
      return "/waiter";
    case "KITCHEN_STAFF":
      return "/kds";
    case "HOST":
      return "/host";
    default:
      return "/";
  }
}

export function hasFeaturePermission(
  role: UserRole,
  managerPermissions: ManagerPermissions,
  permission: FeaturePermissionKey,
): boolean {
  if (permission === "SUPER_ADMIN_ONLY") {
    return role === "SUPER_ADMIN";
  }
  if (permission === "OWNER_ONLY") {
    return role === "SUPER_ADMIN" || role === "OWNER";
  }
  if (role === "SUPER_ADMIN" || role === "OWNER") {
    return true;
  }
  if (role === "MANAGER") {
    return Boolean(managerPermissions[permission]);
  }
  return false;
}

export const EXECUTIVE_ROLES: UserRole[] = ["SUPER_ADMIN", "OWNER", "MANAGER"];
export const FLOOR_SERVICE_ROLES: UserRole[] = ["SUPER_ADMIN", "OWNER", "MANAGER", "WAITER", "HOST"];
export const KITCHEN_AND_OPS_ROLES: UserRole[] = ["SUPER_ADMIN", "OWNER", "MANAGER", "KITCHEN_STAFF", "WAITER"];
export const ALL_EMPLOYEE_ROLES: UserRole[] = [
  "SUPER_ADMIN",
  "OWNER",
  "MANAGER",
  "WAITER",
  "KITCHEN_STAFF",
  "HOST",
];
