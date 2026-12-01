import { describe, it, expect } from "vitest";
import { DEFAULT_MANAGER_PERMISSIONS } from "@/lib/rbac";
import {
  canAccessBranchSwitcher,
  getNavigationForRole,
  isNavItemActive,
} from "@/lib/navigation";

describe("Role-based Sidebar Navigation", () => {
  const labelsFor = (
    role: Parameters<typeof getNavigationForRole>[0],
    perms = DEFAULT_MANAGER_PERMISSIONS,
  ) => getNavigationForRole(role, perms).flatMap((g) => g.items.map((i) => i.label));

  it("exposes SaaS Admin links and branch switcher only to SUPER_ADMIN", () => {
    const labels = labelsFor("SUPER_ADMIN");
    expect(labels).toEqual([
      "SaaS Dashboard",
      "All Restaurants / Tenants",
      "Tenant Management",
      "Subscription Management",
      "Platform Analytics",
      "Integration Health",
      "System Logs",
      "Support Management",
      "Platform Settings",
    ]);
    expect(canAccessBranchSwitcher("SUPER_ADMIN", 2)).toBe(true);
  });

  it("gives OWNER full restaurant navigation without SaaS admin", () => {
    const labels = labelsFor("OWNER");
    expect(labels).toContain("Morning Brief");
    expect(labels).toContain("AI & WhatsApp");
    expect(labels).toContain("Branch Management");
    expect(labels).not.toContain("SaaS Dashboard");
  });

  it("enforces conditional MANAGER permissions and excludes SaaS/AI/channel settings", () => {
    const labels = labelsFor("MANAGER", {
      ...DEFAULT_MANAGER_PERMISSIONS,
      canManageStaff: false,
      canEditMenu: false,
      canManageSettings: false,
    });
    expect(labels).toContain("Manager Dashboard");
    expect(labels).toContain("POS Billing");
    expect(labels).not.toContain("Employees");
    expect(labels).not.toContain("Menu Management");
    expect(labels).not.toContain("Floor Plan");
    expect(labels).not.toContain("AI & WhatsApp");
    expect(labels).not.toContain("SaaS Dashboard");
  });

  it("isolates WAITER, KITCHEN_STAFF, and HOST sidebars strictly", () => {
    expect(labelsFor("WAITER")).toEqual([
      "My Tables",
      "Take Orders",
      "Active Orders",
      "Ready to Serve",
      "Bill Requests",
      "My Shift",
      "My Profile",
    ]);
    expect(labelsFor("KITCHEN_STAFF")).toEqual([
      "Kitchen Display",
      "My Kitchen Station",
      "Active Tickets",
      "Completed Tickets",
      "My Shift",
      "My Profile",
    ]);
    expect(labelsFor("HOST")).toEqual([
      "Reception Dashboard",
      "Floor Plan",
      "Today's Reservations",
      "Walk-ins",
      "Waitlist",
      "Table Availability",
      "Guest Check-in",
      "My Shift",
      "My Profile",
    ]);

    expect(canAccessBranchSwitcher("WAITER", 3)).toBe(false);
    expect(canAccessBranchSwitcher("KITCHEN_STAFF", 3)).toBe(false);
    expect(canAccessBranchSwitcher("HOST", 3)).toBe(false);
  });

  it("matches exact active query parameters without highlighting sibling tabs", () => {
    const waiterNav = getNavigationForRole("WAITER", DEFAULT_MANAGER_PERMISSIONS).flatMap((g) => g.items);
    const activeOrders = waiterNav.find((i) => i.id === "waiter-active")!;
    const readyToServe = waiterNav.find((i) => i.id === "waiter-ready")!;

    expect(isNavItemActive(activeOrders, "/waiter", "tab=ready")).toBe(true);
    expect(isNavItemActive(readyToServe, "/waiter", "tab=ready")).toBe(false);
    expect(isNavItemActive(activeOrders, "/waiter", "tab=ready&filter=ready")).toBe(false);
    expect(isNavItemActive(readyToServe, "/waiter", "tab=ready&filter=ready")).toBe(true);
  });
});
