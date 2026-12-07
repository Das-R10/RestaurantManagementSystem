import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { hasFeaturePermission } from "@/lib/rbac";

const attendanceSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("CLOCK_IN"), targetUserId: z.string().optional(), notes: z.string().optional() }),
  z.object({ action: z.literal("START_BREAK"), targetUserId: z.string().optional() }),
  z.object({ action: z.literal("END_BREAK"), targetUserId: z.string().optional() }),
  z.object({ action: z.literal("CLOCK_OUT"), targetUserId: z.string().optional(), notes: z.string().optional() }),
]);

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId, userId, role, managerPermissions } = auth.ctx;
  const canViewAll = hasFeaturePermission(role, managerPermissions, "canManageStaff");

  const [myActive, logs] = await Promise.all([
    prisma.employeeAttendance.findFirst({
      where: { tenantId, userId, clockOutAt: null },
      orderBy: { clockInAt: "desc" },
    }),
    prisma.employeeAttendance.findMany({
      where: canViewAll
        ? {
            tenantId,
            ...(role !== "SUPER_ADMIN" ? { user: { role: { not: "SUPER_ADMIN" } } } : {}),
          }
        : { tenantId, userId },
      include: {
        user: { select: { id: true, name: true, role: true, employeeCode: true } },
      },
      orderBy: { clockInAt: "desc" },
      take: 50,
    }),
  ]);

  return NextResponse.json({ ok: true, data: { myActive, logs } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = attendanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid attendance payload" }, { status: 400 });
  }

  const { tenantId, userId: actorUserId, role, managerPermissions } = auth.ctx;
  const data = parsed.data;
  const subjectUserId = data.targetUserId ?? actorUserId;

  if (
    subjectUserId !== actorUserId &&
    !hasFeaturePermission(role, managerPermissions, "canManageStaff")
  ) {
    return NextResponse.json(
      { ok: false, error: "Only managers or owners can update another employee's attendance" },
      { status: 403 },
    );
  }

  const member = await prisma.user.findFirst({
    where: {
      id: subjectUserId,
      OR: [{ tenantId }, { memberships: { some: { tenantId, isActive: true } } }],
    },
    include: {
      memberships: { where: { tenantId }, select: { role: true, isActive: true } },
    },
  });
  const tenantMembership = member?.memberships[0];
  if (!member || (tenantMembership && !tenantMembership.isActive)) {
    return NextResponse.json({ ok: false, error: "Employee not found for venue" }, { status: 404 });
  }

  if (subjectUserId !== actorUserId) {
    if ((member.role === "SUPER_ADMIN" || tenantMembership?.role === "SUPER_ADMIN") && role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, error: "Tenant owners and managers cannot modify a Super Admin account" },
        { status: 403 },
      );
    }
    if ((member.role === "OWNER" || tenantMembership?.role === "OWNER") && role !== "SUPER_ADMIN" && role !== "OWNER") {
      return NextResponse.json(
        { ok: false, error: "Managers cannot modify Owner attendance records" },
        { status: 403 },
      );
    }
  }

  const openEntry = await prisma.employeeAttendance.findFirst({
    where: { tenantId, userId: subjectUserId, clockOutAt: null },
    orderBy: { clockInAt: "desc" },
  });

  if (data.action === "CLOCK_IN") {
    if (openEntry) {
      return NextResponse.json({ ok: true, data: openEntry, message: "Already clocked in" });
    }
    const created = await prisma.employeeAttendance.create({
      data: {
        tenantId,
        userId: subjectUserId,
        status: "CLOCKED_IN",
        notes: data.notes,
      },
    });
    return NextResponse.json({ ok: true, data: created });
  }

  if (!openEntry) {
    return NextResponse.json({ ok: false, error: "No active clock-in shift found" }, { status: 400 });
  }

  if (data.action === "START_BREAK") {
    const updated = await prisma.employeeAttendance.update({
      where: { id: openEntry.id },
      data: { status: "ON_BREAK" },
    });
    return NextResponse.json({ ok: true, data: updated });
  }

  if (data.action === "END_BREAK") {
    const updated = await prisma.employeeAttendance.update({
      where: { id: openEntry.id },
      data: { status: "CLOCKED_IN", breakMinutes: openEntry.breakMinutes + 15 },
    });
    return NextResponse.json({ ok: true, data: updated });
  }

  if (data.action === "CLOCK_OUT") {
    const updated = await prisma.employeeAttendance.update({
      where: { id: openEntry.id },
      data: {
        status: "CLOCKED_OUT",
        clockOutAt: new Date(),
        ...(data.notes ? { notes: data.notes } : {}),
      },
    });
    return NextResponse.json({ ok: true, data: updated });
  }

  return NextResponse.json({ ok: false, error: "Unsupported action" }, { status: 400 });
}
