import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession, getSessionCookieOptions, SESSION_COOKIE_NAME } from "@/lib/auth";

export async function POST(req: Request) {
  const session = await getSession();
  if (session) {
    if (session.deviceId) {
      await prisma.deviceRegistration
        .updateMany({
          where: { id: session.deviceId, userId: session.userId },
          data: { isRevoked: true },
        })
        .catch(() => undefined);
    } else {
      await prisma.user
        .update({
          where: { id: session.userId },
          data: { sessionVersion: { increment: 1 } },
        })
        .catch(() => undefined);
    }
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", getSessionCookieOptions(req, 0));
  return res;
}
