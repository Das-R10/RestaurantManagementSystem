import type { UserRole } from "@prisma/client";
import { hasFeaturePermission, type FeaturePermissionKey, type ManagerPermissions } from "@/lib/rbac";

export type NavIconKey =
  | "shield"
  | "building"
  | "sliders"
  | "creditCard"
  | "barChart"
  | "plug"
  | "terminal"
  | "lifeBuoy"
  | "settings"
  | "sun"
  | "briefcase"
  | "calendarCheck"
  | "shoppingBag"
  | "tv"
  | "receipt"
  | "clock3"
  | "messageSquareHeart"
  | "megaphone"
  | "package"
  | "users"
  | "userCog"
  | "utensilsCrossed"
  | "layoutGrid"
  | "qrCode"
  | "bot"
  | "gitBranch"
  | "smartphone"
  | "checkSquare"
  | "bellRing"
  | "doorOpen"
  | "userPlus"
  | "flame"
  | "checkCircle2"
  | "user"
  | "clock";

export interface NavItemConfig {
  id: string;
  label: string;
  href: string;
  icon: NavIconKey;
  roles: UserRole[];
  permission?: FeaturePermissionKey;
  /** Optional base path aliases treated as active for default landing links (e.g. `/` and `/dashboard`) */
  aliasPaths?: string[];
}

export interface NavGroupConfig {
  id: string;
  label: string;
  items: NavItemConfig[];
}

export const ROLE_NAVIGATION_GROUPS: NavGroupConfig[] = [
  // ── SUPER_ADMIN ─────────────────────────────────────────────────────────────
  {
    id: "sa-platform",
    label: "Platform",
    items: [
      { id: "sa-dashboard", label: "SaaS Dashboard", href: "/super-admin", icon: "shield", roles: ["SUPER_ADMIN"] },
      { id: "sa-tenants", label: "All Restaurants / Tenants", href: "/super-admin?view=tenants", icon: "building", roles: ["SUPER_ADMIN"] },
      { id: "sa-management", label: "Tenant Management", href: "/super-admin?view=management", icon: "sliders", roles: ["SUPER_ADMIN"] },
      { id: "sa-subscriptions", label: "Subscription Management", href: "/super-admin?view=subscriptions", icon: "creditCard", roles: ["SUPER_ADMIN"] },
      { id: "sa-analytics", label: "Platform Analytics", href: "/super-admin?view=analytics", icon: "barChart", roles: ["SUPER_ADMIN"] },
    ],
  },
  {
    id: "sa-ops",
    label: "Operations & Support",
    items: [
      { id: "sa-integrations", label: "Integration Health", href: "/super-admin?view=integrations", icon: "plug", roles: ["SUPER_ADMIN"] },
      { id: "sa-logs", label: "System Logs", href: "/super-admin?view=logs", icon: "terminal", roles: ["SUPER_ADMIN"] },
      { id: "sa-support", label: "Support Management", href: "/super-admin?view=support", icon: "lifeBuoy", roles: ["SUPER_ADMIN"] },
      { id: "sa-settings", label: "Platform Settings", href: "/super-admin?view=settings", icon: "settings", roles: ["SUPER_ADMIN"] },
    ],
  },

  // ── OWNER & MANAGER ─────────────────────────────────────────────────────────
  {
    id: "exec-overview",
    label: "Workspace",
    items: [
      { id: "owner-brief", label: "Morning Brief", href: "/", aliasPaths: ["/dashboard"], icon: "sun", roles: ["OWNER"] },
      { id: "owner-manager-desk", label: "Manager Desk", href: "/manager", icon: "briefcase", roles: ["OWNER"] },
      { id: "manager-dashboard", label: "Manager Dashboard", href: "/manager", icon: "briefcase", roles: ["MANAGER"] },
    ],
  },
  {
    id: "exec-foh",
    label: "Floor & Service",
    items: [
      { id: "exec-reservations", label: "Reservations & Floor", href: "/reservations", icon: "calendarCheck", roles: ["OWNER", "MANAGER"] },
      { id: "exec-orders", label: "Unified Orders", href: "/orders", icon: "shoppingBag", roles: ["OWNER", "MANAGER"] },
      { id: "exec-kds", label: "Kitchen Display", href: "/kds", icon: "tv", roles: ["OWNER", "MANAGER"] },
      { id: "owner-billing", label: "POS Billing & Cash", href: "/billing", icon: "receipt", roles: ["OWNER"] },
      { id: "manager-billing", label: "POS Billing", href: "/billing", icon: "receipt", roles: ["MANAGER"] },
      { id: "exec-waitlist", label: "Waitlist & No-Shows", href: "/waitlist", icon: "clock3", roles: ["OWNER", "MANAGER"] },
      { id: "exec-reviews", label: "Reviews & Feedback", href: "/reviews", icon: "messageSquareHeart", roles: ["OWNER", "MANAGER"] },
    ],
  },
  {
    id: "exec-boh",
    label: "Operations & Team",
    items: [
      { id: "exec-promos", label: "Promos & Regulars", href: "/promos", icon: "megaphone", roles: ["OWNER", "MANAGER"] },
      { id: "exec-inventory", label: "Stock & Suppliers", href: "/inventory", icon: "package", roles: ["OWNER", "MANAGER"] },
      { id: "exec-roster", label: "Staff Rosters", href: "/roster", icon: "users", roles: ["OWNER", "MANAGER"] },
      { id: "owner-employees", label: "Employees & Access", href: "/employees", icon: "userCog", roles: ["OWNER"] },
      { id: "manager-employees", label: "Employees", href: "/employees", icon: "userCog", roles: ["MANAGER"], permission: "canManageStaff" },
    ],
  },
  {
    id: "exec-config",
    label: "Menu & Settings",
    items: [
      { id: "owner-menu", label: "Menu & Recipe BOM", href: "/settings/menu", icon: "utensilsCrossed", roles: ["OWNER"] },
      { id: "manager-menu", label: "Menu Management", href: "/settings/menu", icon: "utensilsCrossed", roles: ["MANAGER"], permission: "canEditMenu" },
      { id: "owner-floor", label: "Floor Plan Builder", href: "/settings/floor-plan", icon: "layoutGrid", roles: ["OWNER"] },
      { id: "manager-floor", label: "Floor Plan", href: "/settings/floor-plan", icon: "layoutGrid", roles: ["MANAGER"], permission: "canManageSettings" },
      { id: "owner-qr", label: "Table QR Codes", href: "/qr", icon: "qrCode", roles: ["OWNER"] },
      { id: "owner-ai", label: "AI & WhatsApp", href: "/settings/ai-whatsapp", icon: "bot", roles: ["OWNER"] },
      { id: "owner-channels", label: "Channels & Webhooks", href: "/settings/channels", icon: "plug", roles: ["OWNER"] },
      { id: "owner-settings", label: "Restaurant Settings", href: "/settings/ai-whatsapp?section=restaurant", icon: "settings", roles: ["OWNER"] },
      { id: "owner-branches", label: "Branch Management", href: "/employees?tab=branches", icon: "gitBranch", roles: ["OWNER"] },
    ],
  },

  // ── WAITER ──────────────────────────────────────────────────────────────────
  {
    id: "waiter-service",
    label: "Waiter Service",
    items: [
      { id: "waiter-tables", label: "My Tables", href: "/waiter?tab=floor", icon: "layoutGrid", roles: ["WAITER"] },
      { id: "waiter-take", label: "Take Orders", href: "/waiter?tab=pos", icon: "smartphone", roles: ["WAITER"] },
      { id: "waiter-active", label: "Active Orders", href: "/waiter?tab=ready", icon: "shoppingBag", roles: ["WAITER"] },
      { id: "waiter-ready", label: "Ready to Serve", href: "/waiter?tab=ready&filter=ready", icon: "bellRing", roles: ["WAITER"] },
      { id: "waiter-bills", label: "Bill Requests", href: "/waiter?tab=bills", icon: "receipt", roles: ["WAITER"] },
    ],
  },
  {
    id: "waiter-account",
    label: "Account",
    items: [
      { id: "waiter-shift", label: "My Shift", href: "/profile?tab=shift", icon: "clock", roles: ["WAITER"] },
      { id: "waiter-profile", label: "My Profile", href: "/profile", icon: "user", roles: ["WAITER"] },
    ],
  },

  // ── KITCHEN_STAFF ───────────────────────────────────────────────────────────
  {
    id: "kitchen-ops",
    label: "Kitchen Operations",
    items: [
      { id: "kds-main", label: "Kitchen Display", href: "/kds", icon: "tv", roles: ["KITCHEN_STAFF"] },
      { id: "kds-station", label: "My Kitchen Station", href: "/kds?view=station", icon: "flame", roles: ["KITCHEN_STAFF"] },
      { id: "kds-active", label: "Active Tickets", href: "/kds?view=active", icon: "clock3", roles: ["KITCHEN_STAFF"] },
      { id: "kds-completed", label: "Completed Tickets", href: "/kds?view=completed", icon: "checkCircle2", roles: ["KITCHEN_STAFF"] },
    ],
  },
  {
    id: "kitchen-account",
    label: "Account",
    items: [
      { id: "kds-shift", label: "My Shift", href: "/profile?tab=shift", icon: "clock", roles: ["KITCHEN_STAFF"] },
      { id: "kds-profile", label: "My Profile", href: "/profile", icon: "user", roles: ["KITCHEN_STAFF"] },
    ],
  },

  // ── HOST ────────────────────────────────────────────────────────────────────
  {
    id: "host-reception",
    label: "Reception",
    items: [
      { id: "host-dashboard", label: "Reception Dashboard", href: "/host", icon: "doorOpen", roles: ["HOST"] },
      { id: "host-floor", label: "Floor Plan", href: "/host?view=floor", icon: "layoutGrid", roles: ["HOST"] },
      { id: "host-reservations", label: "Today's Reservations", href: "/host?view=reservations", icon: "calendarCheck", roles: ["HOST"] },
      { id: "host-walkins", label: "Walk-ins", href: "/host?view=walkins", icon: "userPlus", roles: ["HOST"] },
      { id: "host-waitlist", label: "Waitlist", href: "/host?view=waitlist", icon: "clock3", roles: ["HOST"] },
      { id: "host-availability", label: "Table Availability", href: "/host?view=availability", icon: "checkSquare", roles: ["HOST"] },
      { id: "host-checkin", label: "Guest Check-in", href: "/host?view=checkin", icon: "users", roles: ["HOST"] },
    ],
  },
  {
    id: "host-account",
    label: "Account",
    items: [
      { id: "host-shift", label: "My Shift", href: "/profile?tab=shift", icon: "clock", roles: ["HOST"] },
      { id: "host-profile", label: "My Profile", href: "/profile", icon: "user", roles: ["HOST"] },
    ],
  },
];

export function getNavigationForRole(
  role: UserRole,
  managerPermissions: ManagerPermissions,
): NavGroupConfig[] {
  return ROLE_NAVIGATION_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        item.roles.includes(role) &&
        (!item.permission || hasFeaturePermission(role, managerPermissions, item.permission)),
    ),
  })).filter((group) => group.items.length > 0);
}

export function canAccessBranchSwitcher(role: UserRole, branchCount: number): boolean {
  if (role === "SUPER_ADMIN") return branchCount > 0;
  return (role === "OWNER" || role === "MANAGER") && branchCount > 1;
}

export function isNavItemActive(
  item: NavItemConfig,
  pathname: string,
  searchParamsString: string,
): boolean {
  const [targetPath, targetQuery = ""] = item.href.split("?");
  const pathMatches =
    pathname === targetPath || Boolean(item.aliasPaths?.some((alias) => pathname === alias));
  if (!pathMatches) return false;

  const currentParams = new URLSearchParams(searchParamsString);
  if (!targetQuery) {
    // Base route without query stays highlighted when no distinguishing sub-tab/view param is active
    return !currentParams.has("view") && !currentParams.has("tab") && !currentParams.has("section");
  }

  // Default `/waiter` landing (no `?tab=`) maps to My Tables (`/waiter?tab=floor`)
  if (item.id === "waiter-tables" && pathname === "/waiter" && !currentParams.has("tab")) {
    return true;
  }

  const targetParams = new URLSearchParams(targetQuery);
  for (const [k, v] of targetParams.entries()) {
    if (currentParams.get(k) !== v) return false;
  }

  // Distinguish `/waiter?tab=ready` from `/waiter?tab=ready&filter=ready`
  if (targetPath === "/waiter" && targetParams.get("tab") === "ready" && !targetParams.has("filter")) {
    return !currentParams.has("filter");
  }

  return true;
}
