import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { EXECUTIVE_ROLES } from "@/lib/rbac";
import {
  approvePendingQrOrder,
  computeQrSignature,
  ensureQrCodesForTenant,
  renderQrSvg,
} from "@/lib/services/qr";

const qrPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REGENERATE_QR"),
    floorTableId: z.string(),
  }),
  z.object({
    action: z.literal("TOGGLE_APPROVAL_GATE"),
    requireQrOrderApproval: z.boolean(),
  }),
  z.object({
    action: z.literal("APPROVE_QR_ORDER"),
    orderId: z.string(),
  }),
]);

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [tenant, settings, qrCodes, pendingQrOrders] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.tenantSettings.findUnique({ where: { tenantId }, select: { requireQrOrderApproval: true } }),
    ensureQrCodesForTenant(tenantId),
    prisma.order.findMany({
      where: { tenantId, status: "PENDING_APPROVAL" },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  if (!tenant) return NextResponse.json({ ok: false, error: "Tenant not found" }, { status: 404 });

  const origin = req.nextUrl.origin || "";
  const cards = await Promise.all(
    qrCodes.map(async (q) => {
      const sig = computeQrSignature(tenant.slug, q.floorTable.code, q.signatureSecret);
      const relativeUrl = `/order/${tenant.slug}?table=${encodeURIComponent(q.floorTable.code)}&sig=${sig}`;
      const fullUrl = origin ? `${origin}${relativeUrl}` : relativeUrl;
      const svg = await renderQrSvg(fullUrl);
      return {
        id: q.id,
        floorTableId: q.floorTableId,
        tableCode: q.floorTable.code,
        zone: q.floorTable.zone,
        capacity: q.floorTable.capacity,
        scanCount: q.scanCount,
        relativeUrl,
        svg,
      };
    }),
  );

  return NextResponse.json({
    ok: true,
    data: {
      tenant,
      requireQrOrderApproval: settings?.requireQrOrderApproval ?? false,
      cards,
      pendingQrOrders,
    },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER", "HOST"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = qrPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid QR action payload" }, { status: 400 });
  }

  const { tenantId, userId, role } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "REGENERATE_QR") {
      if (!EXECUTIVE_ROLES.includes(role)) {
        return NextResponse.json({ ok: false, error: "Manager or Owner required" }, { status: 403 });
      }
      await prisma.customerQRCode.updateMany({
        where: { tenantId, floorTableId: data.floorTableId },
        data: { signatureSecret: crypto.randomBytes(16).toString("hex") },
      });
      return NextResponse.json({ ok: true });
    }

    if (data.action === "TOGGLE_APPROVAL_GATE") {
      if (!EXECUTIVE_ROLES.includes(role)) {
        return NextResponse.json({ ok: false, error: "Manager or Owner required" }, { status: 403 });
      }
      await prisma.tenantSettings.update({
        where: { tenantId },
        data: { requireQrOrderApproval: data.requireQrOrderApproval },
      });
      return NextResponse.json({ ok: true });
    }

    if (data.action === "APPROVE_QR_ORDER") {
      const updated = await approvePendingQrOrder(tenantId, data.orderId, userId);
      return NextResponse.json({ ok: true, data: updated });
    }

    return NextResponse.json({ ok: false, error: "Unknown QR action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "QR operation failed" },
      { status: 400 },
    );
  }
}
