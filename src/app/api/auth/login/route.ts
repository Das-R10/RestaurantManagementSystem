import { NextResponse, type NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSessionCookieOptions, SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";
import { resolveDefaultWorkspace } from "@/lib/rbac";
import { checkRateLimit, extractClientIp } from "@/lib/rate-limit";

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
    const ip = extractClientIp(req);
    const limit = checkRateLimit(`login:${ip}:${rawIdentifier.toLowerCase()}`, 20, 5 * 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many login attempts. Please wait before retrying." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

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

    const activeMemberships = user.memberships.filter((m) => m.isActive && m.tenant.isActive);
    const homeMembership = user.memberships.find((m) => m.tenantId === user.tenantId);
    const canAccessHomeTenant = user.tenant.isActive && (!homeMembership || homeMembership.isActive);

    let activeTenant = user.tenant;
    let effectiveRole = user.role;

    if (user.role === "SUPER_ADMIN") {
      activeTenant = user.tenant.isActive ? user.tenant : activeMemberships[0]?.tenant ?? user.tenant;
      effectiveRole = "SUPER_ADMIN";
    } else {
      const explicitDefault = activeMemberships.find((m) => m.isDefault);
      const selectedMembership =
        explicitDefault ??
        (canAccessHomeTenant ? homeMembership : undefined) ??
        (canAccessHomeTenant ? undefined : activeMemberships[0]);

      if (!selectedMembership && !canAccessHomeTenant) {
        return NextResponse.json(
          { ok: false, error: "No active restaurant branch assigned to this account." },
          { status: 403 },
        );
      }

      activeTenant = selectedMembership?.tenant ?? user.tenant;
      const rawRole = selectedMembership?.role ?? user.role;
      effectiveRole = rawRole === "SUPER_ADMIN" ? user.role : rawRole;
    }

    const activeTenantId = activeTenant.id;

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
