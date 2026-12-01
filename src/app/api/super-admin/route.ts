import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";

const superAdminSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("TOGGLE_TENANT_ACTIVE"),
    tenantId: z.string(),
    isActive: z.boolean(),
  }),
]);

export async function GET() {
  const auth = await requireApiAuth(["SUPER_ADMIN"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const tenants = await prisma.tenant.findMany({
    include: {
      settings: { select: { autopilotEnabled: true, whatsappMode: true, enabledChannels: true } },
      _count: {
        select: {
          users: true,
          orders: true,
          reservations: true,
          floorTables: true,
          actionItems: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({ ok: true, data: { tenants } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = superAdminSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid super-admin payload" }, { status: 400 });
  }

  if (parsed.data.action === "TOGGLE_TENANT_ACTIVE") {
    const updated = await prisma.tenant.update({
      where: { id: parsed.data.tenantId },
      data: { isActive: parsed.data.isActive },
    });
    return NextResponse.json({ ok: true, data: updated });
  }

  return NextResponse.json({ ok: false, error: "Unsupported action" }, { status: 400 });
}
