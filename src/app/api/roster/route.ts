import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { acceptShiftCover, reportSickCallAndFindCover } from "@/lib/services/roster";

const rosterSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REPORT_SICK"),
    shiftId: z.string(),
    reason: z.string().optional(),
  }),
  z.object({
    action: z.literal("ACCEPT_COVER"),
    coverRequestId: z.string(),
  }),
  z.object({
    action: z.literal("ADD_SHIFT"),
    staffMemberId: z.string(),
    dayIndex: z.number().int().min(0).max(6),
    startTime: z.string(),
    endTime: z.string(),
    hours: z.number().positive(),
    isPeakWindow: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("AUTO_GENERATE_PEAK_ROSTER"),
  }),
]);

import { EXECUTIVE_ROLES } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(EXECUTIVE_ROLES);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const { tenantId } = auth.ctx;
  const [staff, shifts, coverRequests, settings] = await Promise.all([
    prisma.staffMember.findMany({ where: { tenantId, isActive: true }, orderBy: { name: "asc" } }),
    prisma.shift.findMany({
      where: { tenantId },
      include: { staffMember: true, coverRequests: { include: { candidateStaff: true } } },
      orderBy: [{ dayIndex: "asc" }, { startTime: "asc" }],
    }),
    prisma.shiftCoverRequest.findMany({
      where: { tenantId },
      include: { candidateStaff: true, shift: { include: { staffMember: true } } },
      orderBy: { offeredAt: "desc" },
    }),
    prisma.tenantSettings.findUnique({ where: { tenantId } }),
  ]);

  return NextResponse.json({ ok: true, data: { staff, shifts, coverRequests, settings } });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER"]);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  const body = await req.json();
  const parsed = rosterSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid roster payload" }, { status: 400 });
  }

  const { tenantId } = auth.ctx;
  const data = parsed.data;

  try {
    if (data.action === "REPORT_SICK") {
      const res = await reportSickCallAndFindCover(tenantId, data.shiftId, data.reason);
      return NextResponse.json({ ok: true, data: res });
    }
    if (data.action === "ACCEPT_COVER") {
      const updated = await acceptShiftCover(tenantId, data.coverRequestId);
      return NextResponse.json({ ok: true, data: updated });
    }
    if (data.action === "ADD_SHIFT") {
      const member = await prisma.staffMember.findFirst({
        where: { id: data.staffMemberId, tenantId },
      });
      if (!member) return NextResponse.json({ ok: false, error: "Staff not found" }, { status: 404 });

      const shift = await prisma.shift.create({
        data: {
          tenantId,
          staffMemberId: member.id,
          dayIndex: data.dayIndex,
          shiftDate: new Date(),
          startTime: data.startTime,
          endTime: data.endTime,
          hours: data.hours,
          roleRequired: member.role,
          isPeakWindow: data.isPeakWindow,
          status: "SCHEDULED",
        },
      });
      return NextResponse.json({ ok: true, data: shift });
    }
    if (data.action === "AUTO_GENERATE_PEAK_ROSTER") {
      const staff = await prisma.staffMember.findMany({ where: { tenantId, isActive: true } });
      const existing = await prisma.shift.findMany({ where: { tenantId } });
      let added = 0;
      for (const member of staff) {
        for (const peakDay of [4, 5]) {
          const hasShift = existing.some((s) => s.staffMemberId === member.id && s.dayIndex === peakDay);
          if (!hasShift) {
            await prisma.shift.create({
              data: {
                tenantId,
                staffMemberId: member.id,
                dayIndex: peakDay,
                shiftDate: new Date(),
                startTime: "17:00",
                endTime: "23:00",
                hours: 6,
                roleRequired: member.role,
                isPeakWindow: true,
                status: "SCHEDULED",
              },
            });
            added++;
          }
        }
      }
      return NextResponse.json({ ok: true, data: { added } });
    }
    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Roster error" },
      { status: 400 },
    );
  }
}
