import { NextResponse, type NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSessionCookieOptions, SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";
import { resolveDefaultWorkspace } from "@/lib/rbac";

const loginSchema = z
  .object({
    identifier: z.string().min(1).optional(),
    email: z.string().min(1).optional(),
    password: z.string().min(1),
    deviceName: z.string().max(120).optional(),
  })
  .refine((v) => Boolean(v.identifier?.trim() || v.email?.trim()), {
    message: "Email or Employee ID is required",
  });

function detectPlatform(ua: string): string {
  const lower = ua.toLowerCase();
  if (lower.includes("android")) return "Android";
  if (lower.includes("ipad")) return "iPadOS";
  if (lower.includes("iphone") || lower.includes("ios")) return "iOS";
  if (lower.includes("windows")) return "Windows PC";
  if (lower.includes("mac")) return "macOS";
  if (lower.includes("linux")) return "Linux";
  return "Web Terminal";
}

export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
    const parsed = loginSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid email, employee ID, or password format" },
        { status: 400 },
      );
    }

    const rawIdentifier = (parsed.data.identifier ?? parsed.data.email ?? "").trim();
    const isEmail = rawIdentifier.includes("@");

    const user = await prisma.user.findFirst({
      where: isEmail
        ? { email: rawIdentifier.toLowerCase() }
        : {
            OR: [
              { employeeCode: rawIdentifier.toUpperCase() },
              { employeeCode: rawIdentifier },
              { email: rawIdentifier.toLowerCase() },
            ],
          },
      include: {
        tenant: true,
        memberships: {
          where: { isActive: true },
          include: { tenant: true },
        },
      },
    });

    if (!user) {
      return NextResponse.json({ ok: false, error: "Invalid credentials" }, { status: 401 });
    }

    if (!user.isActive) {
      return NextResponse.json(
        { ok: false, error: "Employee account is deactivated. Contact your manager or owner." },
        { status: 403 },
      );
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ ok: false, error: "Invalid credentials" }, { status: 401 });
    }

    const defaultMembership =
      user.memberships.find((m) => m.isDefault && m.tenant.isActive) ??
      user.memberships.find((m) => m.tenant.isActive);

    const activeTenantId = defaultMembership?.tenantId ?? user.tenantId;
    const activeTenant = defaultMembership?.tenant ?? user.tenant;
    const effectiveRole = user.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : defaultMembership?.role ?? user.role;

    const ua = req.headers.get("user-agent") ?? "";
    const platform = detectPlatform(ua);
    const deviceLabel = parsed.data.deviceName?.trim() || `${platform} · ${effectiveRole}`;

    const [device] = await prisma.$transaction([
      prisma.deviceRegistration.create({
        data: {
          tenantId: activeTenantId,
          userId: user.id,
          deviceName: deviceLabel,
          platform,
          roleView: effectiveRole,
          sessionVersion: user.sessionVersion,
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
    ]);

    const token = signSessionToken({
      userId: user.id,
      homeTenantId: user.tenantId,
      activeTenantId,
      role: effectiveRole,
      name: user.name,
      email: user.email,
      employeeCode: user.employeeCode,
      sessionVersion: user.sessionVersion,
      deviceId: device.id,
    });

    const defaultWorkspace = resolveDefaultWorkspace(effectiveRole);

    const res = NextResponse.json({
      ok: true,
      data: {
        userId: user.id,
        name: user.name,
        email: user.email,
        employeeCode: user.employeeCode,
        role: effectiveRole,
        tenantId: activeTenantId,
        tenantName: activeTenant.name,
        defaultWorkspace,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions(req));
    return res;
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Login failed" },
      { status: 500 },
    );
  }
}
