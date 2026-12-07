import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";

const settingsSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("UPDATE_VENUE"),
    name: z.string().min(2),
    address: z.string().min(4),
    mapsUrl: z.string().url(),
    googleReviewUrl: z.string().url(),
    currency: z.string().min(3).max(4),
    currencySymbol: z.string().min(1).max(4),
    timezone: z.string().min(2),
  }),
  z.object({
    action: z.literal("UPDATE_SETTINGS"),
    autopilotEnabled: z.boolean().optional(),
    autoConfirmReservations: z.boolean().optional(),
    autoBackfillWaitlist: z.boolean().optional(),
    autoRoutePositiveReviews: z.boolean().optional(),
    autoSendDipPromos: z.boolean().optional(),
    autoCreateDraftPOs: z.boolean().optional(),
    autoFillSickCalls: z.boolean().optional(),
    keepPublicReviewLinkVisible: z.boolean().optional(),
    preBookingPingHours: z.number().int().min(1).max(12).optional(),
    noShowGraceMinutes: z.number().int().min(10).max(120).optional(),
    reviewCheckInHour: z.number().int().min(6).max(14).optional(),
    dipThresholdPct: z.number().int().min(10).max(70).optional(),
    tableTurnoverMinutes: z.number().int().min(30).max(240).optional(),
    serviceOpenHour: z.number().int().min(0).max(23).optional(),
    serviceCloseHour: z.number().int().min(0).max(23).optional(),
    whatsappMode: z.enum(["SANDBOX", "CLOUD_API"]).optional(),
    whatsappPhoneNumberId: z.string().optional(),
    whatsappVerifyToken: z.string().optional(),
    enabledChannels: z.array(z.string()).optional(),
  }),
  z.object({
    action: z.literal("SAVE_TABLE"),
    tableId: z.string().optional(),
    code: z.string().min(1).max(8),
    zone: z.enum(["INDOOR", "PATIO", "WINDOW"]),
    capacity: z.number().int().min(1).max(20),
    posX: z.number().int().min(0).max(10).default(0),
    posY: z.number().int().min(0).max(10).default(0),
  }),
  z.object({
    action: z.literal("DELETE_TABLE"),
    tableId: z.string(),
  }),
]);

import { EXECUTIVE_ROLES } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(EXECUTIVE_ROLES, "canManageSettings");
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [tenant, tables] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, include: { settings: true } }),
    prisma.floorTable.findMany({ where: { tenantId, isActive: true }, orderBy: { code: "asc" } }),
  ]);

  return NextResponse.json({ ok: true, data: { tenant, tables } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(EXECUTIVE_ROLES, "canManageSettings");
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid settings payload" }, { status: 400 });
  }

  const { tenantId, role } = auth.ctx;
  const data = parsed.data;

  if ((data.action === "UPDATE_VENUE" || data.action === "UPDATE_SETTINGS") && role !== "OWNER" && role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { ok: false, error: "Only Owners can modify restaurant-wide settings and channel secrets" },
      { status: 403 },
    );
  }

  if (data.action === "UPDATE_VENUE") {
    const updated = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        name: data.name,
        address: data.address,
        mapsUrl: data.mapsUrl,
        googleReviewUrl: data.googleReviewUrl,
        currency: data.currency,
        currencySymbol: data.currencySymbol,
        timezone: data.timezone,
      },
    });
    return NextResponse.json({ ok: true, data: updated });
  }

  if (data.action === "UPDATE_SETTINGS") {
    const { action: _ignored, ...fields } = data;
    void _ignored;
    const updated = await prisma.tenantSettings.update({
      where: { tenantId },
      data: fields,
    });
    return NextResponse.json({ ok: true, data: updated });
  }

  if (data.action === "SAVE_TABLE") {
    if (data.tableId) {
      await prisma.floorTable.updateMany({
        where: { id: data.tableId, tenantId },
        data: {
          code: data.code,
          zone: data.zone,
          capacity: data.capacity,
          posX: data.posX,
          posY: data.posY,
        },
      });
      return NextResponse.json({ ok: true });
    }
    const created = await prisma.floorTable.create({
      data: {
        tenantId,
        code: data.code,
        zone: data.zone,
        capacity: data.capacity,
        posX: data.posX,
        posY: data.posY,
      },
    });
    return NextResponse.json({ ok: true, data: created });
  }

  if (data.action === "DELETE_TABLE") {
    await prisma.floorTable.updateMany({
      where: { id: data.tableId, tenantId },
      data: { isActive: false },
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
}
