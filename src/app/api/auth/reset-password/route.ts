import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { generateResetToken, hashResetToken } from "@/lib/auth";
import { checkRateLimit, extractClientIp } from "@/lib/rate-limit";

const resetSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REQUEST_RESET"),
    identifier: z.string().min(1),
  }),
  z.object({
    action: z.literal("CONFIRM_RESET"),
    identifier: z.string().min(1),
    token: z.string().min(8),
    newPassword: z.string().min(6),
  }),
]);

export async function POST(req: Request) {
  try {
    const ip = extractClientIp(req);
    const limit = checkRateLimit(`reset:${ip}`, 10, 15 * 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many password recovery attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const json = await req.json();
    const parsed = resetSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid password recovery request" }, { status: 400 });
    }

    const data = parsed.data;
    const rawId = data.identifier.trim();
    const isEmail = rawId.includes("@");

    const user = await prisma.user.findFirst({
      where: isEmail
        ? { email: rawId.toLowerCase() }
        : { OR: [{ employeeCode: rawId.toUpperCase() }, { employeeCode: rawId }] },
    });

    if (!user || !user.isActive) {
      // Avoid account enumeration while keeping recovery smooth in sandbox
      return NextResponse.json({
        ok: true,
        message: "If an active employee record matches, recovery instructions have been issued.",
      });
    }

    if (data.action === "REQUEST_RESET") {
      const { rawToken, tokenHash } = generateResetToken();
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetTokenHash: tokenHash,
          passwordResetExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      const exposeSandboxToken = process.env.NODE_ENV !== "production" || process.env.ALLOW_SANDBOX_RESET_PREVIEW === "true";

      return NextResponse.json({
        ok: true,
        message: "Password reset token issued (valid for 60 minutes).",
        ...(exposeSandboxToken ? { sandboxResetToken: rawToken } : {}),
      });
    }

    if (data.action === "CONFIRM_RESET") {
      if (
        !user.passwordResetTokenHash ||
        !user.passwordResetExpiresAt ||
        user.passwordResetExpiresAt.getTime() < Date.now()
      ) {
        return NextResponse.json({ ok: false, error: "Reset token is missing or expired" }, { status: 400 });
      }

      if (hashResetToken(data.token.trim()) !== user.passwordResetTokenHash) {
        return NextResponse.json({ ok: false, error: "Invalid password reset token" }, { status: 400 });
      }

      const passwordHash = await bcrypt.hash(data.newPassword, 10);
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordResetTokenHash: null,
          passwordResetExpiresAt: null,
          sessionVersion: { increment: 1 },
        },
      });

      return NextResponse.json({
        ok: true,
        message: "Password updated successfully. All prior sessions have been signed out.",
      });
    }

    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Password reset failed" },
      { status: 500 },
    );
  }
}
