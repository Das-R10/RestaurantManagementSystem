import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { hasFeaturePermission } from "@/lib/rbac";

const devicePostSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("REVOKE_DEVICE"), deviceId: z.string() }),
  z.object({ action: z.literal("REVOKE_ALL_USER_SESSIONS"), targetUserId: z.string() }),
]);

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId, userId, role, managerPermissions } = auth.ctx;
  const canManageAll = hasFeaturePermission(role, managerPermissions, "canManageStaff");

  const devices = await prisma.deviceRegistration.findMany({
    where: canManageAll ? { tenantId } : { tenantId, userId },
    include: {
      user: { select: { id: true, name: true, role: true, employeeCode: true } },
    },
    orderBy: { lastSeenAt: "desc" },
    take: 50,
  });

  return NextResponse.json({ ok: true, data: { devices } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = devicePostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid device request" }, { status: 400 });
  }

  const { tenantId, userId, role, managerPermissions } = auth.ctx;
  const canManageAll = hasFeaturePermission(role, managerPermissions, "canManageStaff");
  const data = parsed.data;

  if (data.action === "REVOKE_DEVICE") {
    const device = await prisma.deviceRegistration.findFirst({
      where: { id: data.deviceId, tenantId },
    });
    if (!device) return NextResponse.json({ ok: false, error: "Device not found" }, { status: 404 });
    if (device.userId !== userId && !canManageAll) {
      return NextResponse.json({ ok: false, error: "Insufficient permissions" }, { status: 403 });
    }

    await prisma.deviceRegistration.update({
      where: { id: device.id },
      data: { isRevoked: true },
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "REVOKE_ALL_USER_SESSIONS") {
    if (data.targetUserId !== userId && !canManageAll) {
      return NextResponse.json({ ok: false, error: "Insufficient permissions" }, { status: 403 });
    }
    const targetUser = await prisma.user.findFirst({
      where: {
        id: data.targetUserId,
        OR: [{ tenantId }, { memberships: { some: { tenantId } } }],
      },
    });
    if (!targetUser) return NextResponse.json({ ok: false, error: "User not found" }, { status: 404 });

    await prisma.$transaction([
      prisma.user.update({
        where: { id: targetUser.id },
        data: { sessionVersion: { increment: 1 } },
      }),
      prisma.deviceRegistration.updateMany({
        where: { userId: targetUser.id, tenantId },
        data: { isRevoked: true },
      }),
    ]);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "Unsupported action" }, { status: 400 });
}
