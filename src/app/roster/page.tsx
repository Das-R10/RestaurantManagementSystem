import React, { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requirePageAuth } from "@/lib/tenant";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/ui/primitives";
import { RosterClient } from "@/components/boh/roster-client";

import { EXECUTIVE_ROLES } from "@/lib/rbac";

async function RosterContent() {
  const ctx = await requirePageAuth(EXECUTIVE_ROLES);
  const [staff, shifts, coverRequests] = await Promise.all([
    prisma.staffMember.findMany({
      where: { tenantId: ctx.tenantId, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.shift.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: [{ dayIndex: "asc" }, { startTime: "asc" }],
    }),
    prisma.shiftCoverRequest.findMany({
      where: { tenantId: ctx.tenantId },
      include: {
        candidateStaff: true,
        shift: { include: { staffMember: true } },
      },
      orderBy: { offeredAt: "desc" },
    }),
  ]);

  return (
    <RosterClient
      staff={staff.map((s) => ({
        id: s.id,
        name: s.name,
        role: s.role,
        maxWeeklyHours: s.maxWeeklyHours,
        availabilityNote: s.availabilityNote,
      }))}
      shifts={shifts.map((sh) => ({
        id: sh.id,
        staffMemberId: sh.staffMemberId,
        dayIndex: sh.dayIndex,
        startTime: sh.startTime,
        endTime: sh.endTime,
        hours: sh.hours,
        status: sh.status,
        isPeakWindow: sh.isPeakWindow,
        coveredByStaffId: sh.coveredByStaffId,
      }))}
      coverRequests={coverRequests.map((cr) => ({
        id: cr.id,
        shiftId: cr.shiftId,
        candidateName: cr.candidateStaff.name,
        sickStaffName: cr.shift.staffMember.name,
        status: cr.status,
        messageText: cr.messageText,
      }))}
    />
  );
}

export default function RosterPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageSkeleton />}>
        <RosterContent />
      </Suspense>
    </AppShell>
  );
}
