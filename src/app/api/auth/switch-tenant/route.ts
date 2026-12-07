import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { getSessionCookieOptions, SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";
import { resolveDefaultWorkspace } from "@/lib/rbac";

const switchSchema = z.object({
  tenantId: z.string().min(1),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const body = await req.json();
  const parsed = switchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid tenantId" }, { status: 400 });
  }

  const targetTenant = await prisma.tenant.findUnique({ where: { id: parsed.data.tenantId } });
  if (!targetTenant || (!targetTenant.isActive && auth.ctx.role !== "SUPER_ADMIN")) {
    return NextResponse.json({ ok: false, error: "Branch not found or inactive" }, { status: 404 });
  }

  const user = await prisma.user.findUnique({
    where: { id: auth.ctx.userId },
    select: { id: true, tenantId: true, role: true, isActive: true },
  });
  if (!user || !user.isActive) {
    return NextResponse.json({ ok: false, error: "User account is inactive" }, { status: 403 });
  }

  let nextRole = user.role;

  if (user.role !== "SUPER_ADMIN") {
    const membership = await prisma.tenantMembership.findUnique({
      where: {
        userId_tenantId: {
          userId: user.id,
          tenantId: targetTenant.id,
        },
      },
    });

    if (membership) {
      if (!membership.isActive) {
        return NextResponse.json(
          { ok: false, error: "Your access to this restaurant branch has been deactivated" },
          { status: 403 },
        );
      }
      nextRole = membership.role === "SUPER_ADMIN" ? user.role : membership.role;
    } else if (targetTenant.id === user.tenantId && targetTenant.isActive) {
      nextRole = user.role;
    } else {
      return NextResponse.json(
        { ok: false, error: "You do not have access to this restaurant branch" },
        { status: 403 },
      );
    }
  }

  const token = signSessionToken({
    userId: auth.ctx.userId,
    homeTenantId: user.tenantId,
    activeTenantId: targetTenant.id,
    role: nextRole,
    name: auth.ctx.session.name,
    email: auth.ctx.session.email,
    employeeCode: auth.ctx.employeeCode,
    sessionVersion: auth.ctx.session.sessionVersion ?? 1,
    deviceId: auth.ctx.session.deviceId,
  });

  const res = NextResponse.json({
    ok: true,
    data: {
      tenantId: targetTenant.id,
      name: targetTenant.name,
      role: nextRole,
      defaultWorkspace: resolveDefaultWorkspace(nextRole),
    },
  });
  res.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions(req));
  return res;
}
