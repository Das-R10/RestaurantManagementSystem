"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { UserRole } from "@prisma/client";
import {
  Sun,
  FlaskConical,
  CalendarCheck2,
  ShoppingBag,
  Clock3,
  MessageSquareHeart,
  Megaphone,
  Package,
  Users,
  UtensilsCrossed,
  LayoutGrid,
  Bot,
  Plug,
  Search,
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  Building2,
  LogOut,
  Moon,
  Menu,
  X,
  Tv,
  ShieldCheck,
  Briefcase,
  Smartphone,
  DoorOpen,
  UserCog,
  Clock,
  ReceiptText,
  QrCode,
  SlidersHorizontal,
  CreditCard,
  BarChart3,
  Terminal,
  LifeBuoy,
  Settings,
  GitBranch,
  CheckSquare,
  BellRing,
  UserPlus,
  Flame,
  CheckCircle2,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { StatusBadge } from "@/components/ui/primitives";
import { SimulatorDrawer } from "@/components/shell/simulator-drawer";
import {
  EXECUTIVE_ROLES,
  hasFeaturePermission,
  resolveDefaultWorkspace,
  type ManagerPermissions,
} from "@/lib/rbac";
import {
  canAccessBranchSwitcher,
  getNavigationForRole,
  isNavItemActive,
  type NavIconKey,
} from "@/lib/navigation";

export interface ShellTenantInfo {
  id: string;
  name: string;
  slug: string;
  currencySymbol: string;
}

export interface ShellProps {
  user: {
    name: string;
    email: string;
    role: UserRole;
    employeeCode?: string | null;
  };
  activeTenant: ShellTenantInfo;
  allTenants: ShellTenantInfo[];
  managerPermissions: ManagerPermissions;
  autopilotEnabled: boolean;
  pendingActionCount: number;
  pendingActionsPreview: Array<{ id: string; title: string; category: string }>;
  initialAttendanceStatus: string | null;
  children: React.ReactNode;
}

const ICON_MAP: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  shield: ShieldCheck,
  building: Building2,
  sliders: SlidersHorizontal,
  creditCard: CreditCard,
  barChart: BarChart3,
  plug: Plug,
  terminal: Terminal,
  lifeBuoy: LifeBuoy,
  settings: Settings,
  sun: Sun,
  briefcase: Briefcase,
  calendarCheck: CalendarCheck2,
  shoppingBag: ShoppingBag,
  tv: Tv,
  receipt: ReceiptText,
  clock3: Clock3,
  messageSquareHeart: MessageSquareHeart,
  megaphone: Megaphone,
  package: Package,
  users: Users,
  userCog: UserCog,
  utensilsCrossed: UtensilsCrossed,
  layoutGrid: LayoutGrid,
  qrCode: QrCode,
  bot: Bot,
  gitBranch: GitBranch,
  smartphone: Smartphone,
  checkSquare: CheckSquare,
  bellRing: BellRing,
  doorOpen: DoorOpen,
  userPlus: UserPlus,
  flame: Flame,
  checkCircle2: CheckCircle2,
  user: User,
  clock: Clock,
};

function SearchParamsObserver({ onChange }: { onChange: (value: string) => void }) {
  const searchParams = useSearchParams();
  const str = searchParams.toString();
  useEffect(() => {
    onChange(str);
  }, [str, onChange]);
  return null;
}

export function AppShellClient({
  user,
  activeTenant,
  allTenants,
  managerPermissions,
  autopilotEnabled: initialAutopilot,
  pendingActionCount,
  pendingActionsPreview,
  initialAttendanceStatus,
  children,
}: ShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [searchString, setSearchString] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [bellOpen, setBellOpen] = useState(false);
  const [autopilotOverride, setAutopilotOverride] = useState<boolean | null>(null);
  const [attendanceStatus, setAttendanceStatus] = useState<string | null>(initialAttendanceStatus);
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  const autopilot = autopilotOverride ?? initialAutopilot;
  const isExecutive = EXECUTIVE_ROLES.includes(user.role);
  const showBranchSwitcher = canAccessBranchSwitcher(user.role, allTenants.length);
  const showPublicOrderShortcut = ["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"].includes(user.role);
  const homeHref = resolveDefaultWorkspace(user.role);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === "Escape") {
        setSearchOpen(false);
        setBellOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const visibleGroups = getNavigationForRole(user.role, managerPermissions);
  const allNavItems = visibleGroups.flatMap((g) => g.items);
  const filteredNavItems = allNavItems.filter((item) =>
    item.label.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  function toggleDarkMode() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
  }

  async function handleTenantSwitch(tenantId: string) {
    const res = await fetch("/api/auth/switch-tenant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId }),
    });
    const json = (await res.json()) as { ok: boolean; data?: { defaultWorkspace?: string } };
    if (json.ok && json.data?.defaultWorkspace && user.role !== "SUPER_ADMIN") {
      router.push(json.data.defaultWorkspace);
    }
    router.refresh();
  }

  async function toggleAutopilot() {
    if (!hasFeaturePermission(user.role, managerPermissions, "canManageSettings")) return;
    const next = !autopilot;
    setAutopilotOverride(next);
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "UPDATE_SETTINGS", autopilotEnabled: next }),
    });
    router.refresh();
  }

  async function toggleAttendance() {
    setAttendanceBusy(true);
    try {
      const action = attendanceStatus ? "CLOCK_OUT" : "CLOCK_IN";
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as { ok: boolean; data?: { status: string } };
      if (json.ok) {
        setAttendanceStatus(action === "CLOCK_IN" ? "CLOCKED_IN" : null);
        router.refresh();
      }
    } finally {
      setAttendanceBusy(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div className="space-y-4 overflow-y-auto px-3 py-4">
        <div className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-2.5 dark:border-stone-800 dark:bg-stone-950">
          <Link href={homeHref} className="flex items-center gap-2.5">
            <Image
              src="/branding/rms-icon.png"
              alt="RMS"
              width={32}
              height={32}
              className="h-8 w-8 shrink-0 rounded-lg border border-[#E7E5E4] bg-white object-contain"
            />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[#1C1917] dark:text-stone-100">
                  {activeTenant.name}
                </p>
                <p className="truncate font-mono text-[11px] text-[#57534E] dark:text-stone-400">
                  RMS · {user.role.replace("_", " ")} · {activeTenant.currencySymbol}
                </p>
              </div>
            )}
          </Link>
          {!collapsed && showBranchSwitcher && (
            <div className="mt-2 border-t border-[#E7E5E4] pt-2 dark:border-stone-800">
              <label className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-[#57534E]">
                <Building2 className="h-3 w-3" /> Switch Branch
              </label>
              <select
                value={activeTenant.id}
                onChange={(e) => handleTenantSwitch(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E7E5E4] bg-white px-2 py-1 text-xs text-[#1C1917] dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
              >
                {allTenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {isExecutive && (
          <button
            onClick={() => {
              setSimulatorOpen(true);
              setMobileOpen(false);
            }}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg border border-orange-200 bg-orange-50/80 px-3 py-2 text-xs font-semibold text-[#C2410C] transition-colors hover:bg-orange-100 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-300 cursor-pointer",
              collapsed && "justify-center px-2",
            )}
            title="Live Simulator Drawer"
          >
            <FlaskConical className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Simulate Live Event</span>}
          </button>
        )}

        <nav className="space-y-4" aria-label="Primary Workspace Navigation">
          {visibleGroups.map((group) => (
            <div key={group.id}>
              {!collapsed && (
                <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#57534E]/80 dark:text-stone-500">
                  {group.label}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = ICON_MAP[item.icon];
                  const active = isNavItemActive(item, pathname, searchString);
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      title={item.label}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                        active
                          ? "bg-stone-100 font-semibold text-[#1C1917] dark:bg-stone-800 dark:text-white"
                          : "text-[#57534E] hover:bg-stone-50 hover:text-[#1C1917] dark:text-stone-400 dark:hover:bg-stone-800/60 dark:hover:text-stone-100",
                        collapsed && "justify-center px-2",
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          active ? "text-[#C2410C]" : "text-[#57534E] dark:text-stone-400",
                        )}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="space-y-2 border-t border-[#E7E5E4] p-3 dark:border-stone-800">
        {!collapsed && showPublicOrderShortcut && (
          <Link
            href={`/order/${activeTenant.slug}`}
            target="_blank"
            className="flex items-center justify-between rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-2.5 py-1.5 text-xs text-[#57534E] hover:text-[#1C1917] dark:border-stone-800 dark:bg-stone-950 dark:text-stone-300"
          >
            <span>Public Order Page</span>
            <span className="font-mono text-[10px] text-[#047857]">LIVE ↗</span>
          </Link>
        )}
        <div className="flex items-center justify-between gap-2 px-1">
          {!collapsed && (
            <Link href="/profile" className="min-w-0 flex-1 rounded-md px-1 py-0.5 hover:bg-stone-50 dark:hover:bg-stone-800/60">
              <p className="truncate text-xs font-medium text-[#1C1917] dark:text-stone-200">
                {user.name}
              </p>
              <p className="truncate font-mono text-[10px] text-[#57534E] dark:text-stone-400">
                {user.role.replace("_", " ")}
                {user.employeeCode ? ` · ${user.employeeCode}` : ""}
              </p>
            </Link>
          )}
          <button
            onClick={handleLogout}
            title="Sign out"
            className="rounded-lg p-1.5 text-[#57534E] hover:bg-stone-100 hover:text-[#1C1917] dark:text-stone-400 dark:hover:bg-stone-800 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
        {!collapsed && (
          <p className="px-1 text-[10px] text-[#57534E]/80 dark:text-stone-500">
            Powered by <span className="font-semibold text-[#29211D] dark:text-stone-300">RMS</span>
          </p>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#FAFAF9] dark:bg-[#111110]">
      <Suspense fallback={null}>
        <SearchParamsObserver onChange={setSearchString} />
      </Suspense>

      <aside
        className={cn(
          "no-print hidden shrink-0 border-r border-[#E7E5E4] bg-white transition-all duration-200 md:block dark:border-stone-800 dark:bg-stone-900",
          collapsed ? "w-[70px]" : "w-64",
        )}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-stone-950/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 h-full w-68 border-r border-[#E7E5E4] bg-white dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-center justify-between border-b border-[#E7E5E4] px-4 py-3 dark:border-stone-800">
              <div className="flex items-center gap-2">
                <Image
                  src="/branding/rms-icon.png"
                  alt="RMS"
                  width={24}
                  height={24}
                  className="h-6 w-6 rounded-md border border-[#E7E5E4] object-contain"
                />
                <span className="text-sm font-semibold">RMS</span>
              </div>
              <button onClick={() => setMobileOpen(false)} className="p-1" aria-label="Close menu">
                <X className="h-4 w-4" />
              </button>
            </div>
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#E7E5E4] bg-white/95 px-4 backdrop-blur-xs md:px-6 dark:border-stone-800 dark:bg-stone-900/95">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-[#57534E] hover:bg-stone-100 md:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              onClick={() => setCollapsed((c) => !c)}
              className="hidden rounded-lg p-1.5 text-[#57534E] hover:bg-stone-100 md:inline-flex dark:text-stone-400 dark:hover:bg-stone-800 cursor-pointer"
              aria-label="Toggle sidebar"
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>

            <Link
              href={homeHref}
              className="hidden items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-semibold text-[#29211D] hover:bg-stone-100 sm:inline-flex dark:text-stone-200 dark:hover:bg-stone-800"
            >
              <Image
                src="/branding/rms-icon.png"
                alt="RMS"
                width={20}
                height={20}
                className="h-5 w-5 rounded-sm object-contain"
              />
              <span>RMS</span>
            </Link>

            <button
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 py-1.5 text-xs text-[#57534E] hover:border-stone-300 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-400 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Jump to workspace...</span>
              <kbd className="rounded border border-[#E7E5E4] bg-white px-1.5 py-0.5 font-mono text-[10px] dark:border-stone-700 dark:bg-stone-900">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleAttendance}
              disabled={attendanceBusy}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                attendanceStatus
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-[#E7E5E4] bg-[#FAFAF9] text-[#57534E] hover:border-stone-300",
              )}
              title="Clock in / out of your shift"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{attendanceStatus ? "On Shift" : "Clock In"}</span>
            </button>

            {isExecutive && (
              <>
                <button
                  onClick={toggleAutopilot}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                    autopilot
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300",
                  )}
                  title="Toggle AI Autopilot Mode"
                >
                  <span
                    className={cn("h-2 w-2 rounded-full", autopilot ? "bg-[#047857]" : "bg-amber-500")}
                  />
                  <span className="hidden sm:inline">Autopilot:</span>
                  <span>{autopilot ? "Active" : "Paused"}</span>
                </button>

                <div className="relative">
                  <button
                    onClick={() => setBellOpen((b) => !b)}
                    className="relative inline-flex items-center gap-1.5 rounded-lg border border-[#E7E5E4] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917] hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 cursor-pointer"
                  >
                    <Bell className="h-4 w-4 text-[#C2410C]" />
                    <span className="hidden sm:inline">Needs You</span>
                    <span className="rounded-full bg-[#C2410C] px-1.5 py-0.2 font-mono text-[11px] font-semibold text-white">
                      {pendingActionCount}
                    </span>
                  </button>

                  {bellOpen && (
                    <div className="absolute right-0 mt-2 w-80 rounded-xl border border-[#E7E5E4] bg-white p-3 shadow-lg dark:border-stone-800 dark:bg-stone-900">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#1C1917] dark:text-stone-100">
                          Pending Approvals
                        </span>
                        <Link
                          href={user.role === "MANAGER" ? "/manager" : "/"}
                          onClick={() => setBellOpen(false)}
                          className="text-xs font-medium text-[#C2410C] hover:underline"
                        >
                          Open Queue
                        </Link>
                      </div>
                      {pendingActionsPreview.length === 0 ? (
                        <p className="py-4 text-center text-xs text-[#57534E]">
                          All clear — zero items waiting on you.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {pendingActionsPreview.map((item) => (
                            <Link
                              key={item.id}
                              href={user.role === "MANAGER" ? "/manager" : "/"}
                              onClick={() => setBellOpen(false)}
                              className="block rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-2.5 hover:border-stone-300 dark:border-stone-800 dark:bg-stone-950"
                            >
                              <StatusBadge tone="amber" className="mb-1">
                                {item.category.replace("_", " ")}
                              </StatusBadge>
                              <p className="text-xs font-medium text-[#1C1917] dark:text-stone-100">
                                {item.title}
                              </p>
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}

            <button
              onClick={toggleDarkMode}
              title="Toggle light/dark theme"
              className="rounded-lg border border-[#E7E5E4] bg-white p-1.5 text-[#57534E] hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 cursor-pointer"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>

      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-stone-950/40 pt-24 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-[#E7E5E4] bg-white shadow-xl dark:border-stone-800 dark:bg-stone-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-[#E7E5E4] px-4 py-3 dark:border-stone-800">
              <Search className="h-4 w-4 text-[#57534E]" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search workspaces and modules..."
                className="w-full bg-transparent text-sm outline-none placeholder:text-[#57534E]"
              />
            </div>
            <div className="max-h-72 overflow-y-auto p-2">
              {filteredNavItems.map((item) => {
                const Icon = ICON_MAP[item.icon];
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={() => setSearchOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#1C1917] hover:bg-stone-100 dark:text-stone-100 dark:hover:bg-stone-800"
                  >
                    <Icon className="h-4 w-4 text-[#C2410C]" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
              {isExecutive && (
                <button
                  onClick={() => {
                    setSearchOpen(false);
                    setSimulatorOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#C2410C] hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer"
                >
                  <FlaskConical className="h-4 w-4" />
                  <span>Open Live Sales Simulator Drawer</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {isExecutive && (
        <SimulatorDrawer
          open={simulatorOpen}
          onClose={() => setSimulatorOpen(false)}
          tenantName={activeTenant.name}
        />
      )}
    </div>
  );
}
