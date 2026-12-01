import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { UserRole } from "@prisma/client";

export const SESSION_COOKIE_NAME = "tableops_session";

export interface SessionPayload {
  userId: string;
  homeTenantId: string;
  activeTenantId: string;
  role: UserRole;
  name: string;
  email: string;
  employeeCode?: string | null;
  sessionVersion?: number;
  deviceId?: string | null;
  exp: number;
}

function getSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (secret && secret.trim().length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET environment variable must be configured in production.");
  }
  return "tableops-saas-dev-secret-2026-change-in-production";
}

export function getSessionCookieOptions(req?: Request, maxAgeSeconds = 60 * 60 * 24 * 7) {
  const forwardedProto = req?.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const isHttps =
    forwardedProto === "https" ||
    Boolean(req?.url.startsWith("https://")) ||
    process.env.VERCEL === "1";

  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: isHttps,
    maxAge: maxAgeSeconds,
  };
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function signSessionToken(payload: Omit<SessionPayload, "exp">, ttlHours = 24 * 7): string {
  const fullPayload: SessionPayload = {
    ...payload,
    sessionVersion: payload.sessionVersion ?? 1,
    exp: Date.now() + ttlHours * 60 * 60 * 1000,
  };
  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = crypto
    .createHmac("sha256", getSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as SessionPayload;
    if (!parsed.userId || !parsed.homeTenantId || !parsed.activeTenantId || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(raw);
}

/**
 * Synchronous deterministic tenant resolution from a signed session payload.
 * Non-SUPER_ADMIN users are pinned unless backed by an explicit TenantMembership DB record
 * (validated asynchronously in resolveVerifiedAuthContext).
 */
export function resolveAuthorizedTenantId(
  session: SessionPayload,
  authorizedTenantIds?: string[],
): string {
  if (session.role === "SUPER_ADMIN") {
    return session.activeTenantId || session.homeTenantId;
  }
  if (
    authorizedTenantIds &&
    session.activeTenantId &&
    authorizedTenantIds.includes(session.activeTenantId)
  ) {
    return session.activeTenantId;
  }
  return session.homeTenantId;
}

export function isRoleAllowed(role: UserRole, allowed: UserRole[]): boolean {
  return allowed.includes(role);
}

export function hashResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateResetToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(24).toString("hex");
  return { rawToken, tokenHash: hashResetToken(rawToken) };
}
