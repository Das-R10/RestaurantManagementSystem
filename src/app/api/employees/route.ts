import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { generateResetToken } from "@/lib/auth";
import { resolveManagerPermissions, type ManagerPermissions } from "@/lib/rbac";

const employeePostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("CREATE_EMPLOYEE"),
    name: z.string().min(2),
    email: z.string().email(),
    password: z.string().min(6),
    role: z.enum(["OWNER", "MANAGER", "WAITER", "KITCHEN_STAFF", "HOST"]),
    employeeCode: z.string().min(2).max(20).optional(),
    phone: z.string().optional(),
    section: z.string().optional(),
    maxDiscountPct: z.number().min(0).max(50).default(0),
    canMergeTables: z.boolean().default(false),
    canProcessRefunds: z.boolean().default(false),
    canReopenKds: z.boolean().default(false),
    branchIds: z.array(z.string()).optional(),
  }),
  z.object({
    action: z.literal("UPDATE_EMPLOYEE"),
    userId: z.string(),
    name: z.string().min(2),
    role: z.enum(["OWNER", "MANAGER", "WAITER", "KITCHEN_STAFF", "HOST"]),
    phone: z.string().optional(),
    section: z.string().optional(),
    maxDiscountPct: z.number().min(0).max(50).default(0),
    canMergeTables: z.boolean().default(false),
    canProcessRefunds: z.boolean().default(false),
    canReopenKds: z.boolean().default(false),
    branchIds: z.array(z.string()).optional(),
  }),
  z.object({
    action: z.literal("TOGGLE_ACTIVE"),
    userId: z.string(),
    isActive: z.boolean(),
  }),
  z.object({
    action: z.literal("FORCE_SET_PASSWORD"),
    userId: z.string(),
    newPassword: z.string().min(6),
  }),
  z.object({
    action: z.literal("ISSUE_RESET_TOKEN"),
    userId: z.string(),
  }),
  z.object({
    action: z.literal("UPDATE_MANAGER_PERMISSIONS"),
    permissions: z.object({
      canViewRevenue: z.boolean(),
      canApprovePO: z.boolean(),
      canApprovePromos: z.boolean(),
      canManageStaff: z.boolean(),
      canManageSettings: z.boolean(),
      canIssueRefunds: z.boolean(),
      canEditMenu: z.boolean(),
      canViewReports: z.boolean(),
    }),
  }),
]);

export async function GET() {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER"], "canManageStaff");
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId, role: actorRole, authorizedBranches } = auth.ctx;
  const allowedBranchSet = new Set(authorizedBranches.map((b) => b.id));

  const [memberships, directUsers, attendance, devices, settings] = await Promise.all([
    prisma.tenantMembership.findMany({
      where: { tenantId },
      include: {
        user: {
          include: { profile: true },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findMany({
      where: { tenantId },
      include: {
        profile: true,
        memberships: { where: { isActive: true }, select: { tenantId: true, role: true } },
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
    prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { managerPermissionsJson: true },
    }),
  ]);

  const userMap = new Map<string, (typeof directUsers)[number]>();
  for (const u of directUsers) {
    userMap.set(u.id, u);
  }
  for (const m of memberships) {
    if (!userMap.has(m.userId)) {
      userMap.set(m.userId, {
        ...m.user,
        memberships: [{ tenantId: m.tenantId, role: m.role }],
      });
    }
  }

  const employees = Array.from(userMap.values())
    .filter((u) => {
      if (actorRole === "SUPER_ADMIN") return true;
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
        actorRole === "SUPER_ADMIN"
          ? u.memberships.map((m) => m.tenantId)
          : u.memberships.filter((m) => allowedBranchSet.has(m.tenantId)).map((m) => m.tenantId),
    }));

  const managerPermissions: ManagerPermissions = resolveManagerPermissions(
    settings?.managerPermissionsJson,
  );

  return NextResponse.json({
    ok: true,
    data: {
      employees,
      attendance,
      devices,
      authorizedBranches: auth.ctx.authorizedBranches,
      managerPermissions,
    },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER"], "canManageStaff");
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = employeePostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid employee request" }, { status: 400 });
  }

  const { tenantId, role: actorRole, authorizedBranches } = auth.ctx;
  const allowedBranchSet = new Set(authorizedBranches.map((b) => b.id));
  const data = parsed.data;

  try {
    if (data.action === "UPDATE_MANAGER_PERMISSIONS") {
      if (actorRole !== "OWNER" && actorRole !== "SUPER_ADMIN") {
        return NextResponse.json(
          { ok: false, error: "Only owners can change manager permission policies" },
          { status: 403 },
        );
      }
      await prisma.tenantSettings.update({
        where: { tenantId },
        data: { managerPermissionsJson: data.permissions },
      });
      return NextResponse.json({ ok: true, data: data.permissions });
    }

    if (data.action === "CREATE_EMPLOYEE") {
      if (data.role === "OWNER" && actorRole !== "OWNER" && actorRole !== "SUPER_ADMIN") {
        return NextResponse.json(
          { ok: false, error: "Managers cannot provision Owner accounts" },
          { status: 403 },
        );
      }

      const existingEmail = await prisma.user.findUnique({
        where: { email: data.email.toLowerCase() },
      });
      if (existingEmail) {
        return NextResponse.json({ ok: false, error: "Email already in use" }, { status: 409 });
      }

      const count = await prisma.user.count({ where: { tenantId } });
      const employeeCode = (data.employeeCode?.trim() || `EMP-${String(count + 1).padStart(3, "0")}`).toUpperCase();
      const passwordHash = await bcrypt.hash(data.password, 10);

      const requestedBranches = (data.branchIds && data.branchIds.length > 0 ? data.branchIds : [tenantId]).filter(
        (id) => actorRole === "SUPER_ADMIN" || allowedBranchSet.has(id),
      );
      if (!requestedBranches.includes(tenantId)) requestedBranches.unshift(tenantId);

      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            tenantId,
            employeeCode,
            email: data.email.toLowerCase(),
            name: data.name.trim(),
            passwordHash,
            role: data.role,
            isActive: true,
          },
        });

        await tx.employeeProfile.create({
          data: {
            tenantId,
            userId: user.id,
            phone: data.phone,
            section: data.section,
            maxDiscountPct: data.maxDiscountPct,
            canMergeTables: data.canMergeTables,
            canProcessRefunds: data.canProcessRefunds,
            canReopenKds: data.canReopenKds,
          },
        });

        await tx.tenantMembership.createMany({
          data: requestedBranches.map((branchId) => ({
            userId: user.id,
            tenantId: branchId,
            role: data.role,
            isDefault: branchId === tenantId,
            isActive: true,
          })),
        });

        return user;
      });

      return NextResponse.json(
        {
          ok: true,
          data: {
            id: created.id,
            name: created.name,
            email: created.email,
            employeeCode: created.employeeCode,
            role: created.role,
            tenantId: created.tenantId,
            isActive: created.isActive,
          },
        },
        { status: 201 },
      );
    }

    // Ensure target user belongs to the active tenant (prevent cross-tenant IDOR!)
    const targetMembership = await prisma.tenantMembership.findUnique({
      where: { userId_tenantId: { userId: data.userId, tenantId } },
    });
    const targetUser = await prisma.user.findFirst({
      where: {
        id: data.userId,
        OR: [{ tenantId }, { memberships: { some: { tenantId } } }],
      },
      include: {
        memberships: { select: { tenantId: true, role: true, isActive: true } },
      },
    });

    if (!targetUser) {
      return NextResponse.json({ ok: false, error: "Employee not found for this venue" }, { status: 404 });
    }

    const targetIsSuperAdmin =
      targetUser.role === "SUPER_ADMIN" ||
      targetMembership?.role === "SUPER_ADMIN" ||
      targetUser.memberships.some((m) => m.role === "SUPER_ADMIN");

    if (targetIsSuperAdmin && actorRole !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, error: "Tenant owners and managers cannot modify a Super Admin account" },
        { status: 403 },
      );
    }

    const targetIsOwner = targetUser.role === "OWNER" || targetMembership?.role === "OWNER";

    if (targetIsOwner && actorRole !== "SUPER_ADMIN" && actorRole !== "OWNER") {
      return NextResponse.json(
        { ok: false, error: "Insufficient privileges to modify Owner accounts" },
        { status: 403 },
      );
    }

    if (targetUser.tenantId !== tenantId && actorRole !== "SUPER_ADMIN") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Cannot modify global user account, password, active status, or profile belonging to another home tenant",
        },
        { status: 403 },
      );
    }

    if (data.action === "UPDATE_EMPLOYEE") {
      if (data.role === "OWNER" && actorRole !== "OWNER" && actorRole !== "SUPER_ADMIN") {
        return NextResponse.json({ ok: false, error: "Managers cannot assign Owner role" }, { status: 403 });
      }

      const validBranchIds = (data.branchIds && data.branchIds.length > 0 ? data.branchIds : [tenantId]).filter(
        (id) => actorRole === "SUPER_ADMIN" || allowedBranchSet.has(id),
      );
      if (!validBranchIds.includes(tenantId)) validBranchIds.unshift(tenantId);

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: targetUser.id },
          data: {
            name: data.name.trim(),
            role: data.role,
            sessionVersion: { increment: 1 },
          },
        });

        await tx.employeeProfile.upsert({
          where: { userId: targetUser.id },
          update: {
            phone: data.phone,
            section: data.section,
            maxDiscountPct: data.maxDiscountPct,
            canMergeTables: data.canMergeTables,
            canProcessRefunds: data.canProcessRefunds,
            canReopenKds: data.canReopenKds,
          },
          create: {
            tenantId,
            userId: targetUser.id,
            phone: data.phone,
            section: data.section,
            maxDiscountPct: data.maxDiscountPct,
            canMergeTables: data.canMergeTables,
            canProcessRefunds: data.canProcessRefunds,
            canReopenKds: data.canReopenKds,
          },
        });

        await tx.tenantMembership.updateMany({
          where: {
            userId: targetUser.id,
            tenantId: { in: Array.from(allowedBranchSet) },
          },
          data: { isActive: false },
        });

        for (const branchId of validBranchIds) {
          await tx.tenantMembership.upsert({
            where: { userId_tenantId: { userId: targetUser.id, tenantId: branchId } },
            update: { role: data.role, isActive: true },
            create: {
              userId: targetUser.id,
              tenantId: branchId,
              role: data.role,
              isDefault: branchId === tenantId,
              isActive: true,
            },
          });
        }
      });

      return NextResponse.json({ ok: true });
    }

    if (data.action === "TOGGLE_ACTIVE") {
      if (targetUser.id === auth.ctx.userId && !data.isActive) {
        return NextResponse.json(
          { ok: false, error: "You cannot deactivate your own active account" },
          { status: 400 },
        );
      }
      await prisma.$transaction([
        prisma.user.update({
          where: { id: targetUser.id },
          data: { isActive: data.isActive, sessionVersion: { increment: 1 } },
        }),
        prisma.tenantMembership.updateMany({
          where: { userId: targetUser.id, tenantId },
          data: { isActive: data.isActive },
        }),
      ]);
      if (targetMembership) {
        await prisma.deviceRegistration.updateMany({
          where: { userId: targetUser.id, tenantId },
          data: { isRevoked: !data.isActive },
        });
      }
      return NextResponse.json({ ok: true });
    }

    if (data.action === "FORCE_SET_PASSWORD") {
      const passwordHash = await bcrypt.hash(data.newPassword, 10);
      await prisma.user.update({
        where: { id: targetUser.id },
        data: { passwordHash, sessionVersion: { increment: 1 } },
      });
      return NextResponse.json({ ok: true });
    }

    if (data.action === "ISSUE_RESET_TOKEN") {
      const { rawToken, tokenHash } = generateResetToken();
      await prisma.user.update({
        where: { id: targetUser.id },
        data: {
          passwordResetTokenHash: tokenHash,
          passwordResetExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      return NextResponse.json({ ok: true, data: { resetToken: rawToken, identifier: targetUser.employeeCode ?? targetUser.email } });
    }

    return NextResponse.json({ ok: false, error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Employee update failed" },
      { status: 400 },
    );
  }
}
