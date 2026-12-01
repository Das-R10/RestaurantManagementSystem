import { prisma } from "@/lib/db";
import { dispatchWhatsAppMessage } from "@/lib/messaging/whatsapp";

export async function reportSickCallAndFindCover(
  tenantId: string,
  shiftId: string,
  sickReason = "Reported sick via WhatsApp",
) {
  const [tenant, shift] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.shift.findFirst({
      where: { id: shiftId, tenantId },
      include: { staffMember: true },
    }),
  ]);

  if (!tenant || !shift) throw new Error("Shift not found for tenant.");

  await prisma.shift.updateMany({
    where: { id: shift.id, tenantId },
    data: {
      status: "SICK_UNCOVERED",
      sickReason,
      coveredByStaffId: null,
    },
  });

  // Find active qualified staff with same role (or Chef covering Line Cook) not working that dayIndex
  const allStaff = await prisma.staffMember.findMany({
    where: { tenantId, isActive: true, id: { not: shift.staffMemberId } },
    include: { shifts: true },
  });

  const candidates = allStaff.filter((member) => {
    const roleMatches =
      member.role === shift.roleRequired ||
      (shift.roleRequired === "LINE_COOK" && member.role === "CHEF");
    if (!roleMatches) return false;

    const alreadyWorkingDay = member.shifts.some(
      (s) => s.dayIndex === shift.dayIndex && s.status !== "SICK_UNCOVERED",
    );
    if (alreadyWorkingDay) return false;

    const currentWeeklyHours = member.shifts.reduce((sum, s) => sum + s.hours, 0);
    return currentWeeklyHours + shift.hours <= member.maxWeeklyHours;
  });

  const bestCandidate = candidates[0];
  if (!bestCandidate) {
    // Escalate to Morning Brief "Needs You"
    await prisma.actionItem.create({
      data: {
        tenantId,
        category: "SICK_SHIFT",
        title: `Uncovered Sick Shift · ${shift.staffMember.name}`,
        subtitle: `${shift.roleRequired} (${shift.startTime}–${shift.endTime}) has no standby candidate available.`,
        urgency: "HIGH",
        status: "PENDING",
        targetEntityType: "Shift",
        targetEntityId: shift.id,
      },
    });
    return { shiftId: shift.id, coverOfferedTo: null, escalated: true };
  }

  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const dayLabel = dayNames[shift.dayIndex] ?? "Today";
  const messageText = `Hi ${bestCandidate.name}, ${shift.staffMember.name} called in sick for ${dayLabel} ${shift.startTime}–${shift.endTime} (${shift.roleRequired}) at ${tenant.name}. Reply ACCEPT to claim this shift.`;

  const coverReq = await prisma.shiftCoverRequest.create({
    data: {
      tenantId,
      shiftId: shift.id,
      candidateStaffId: bestCandidate.id,
      status: "OFFERED",
      messageText,
    },
  });

  await prisma.shift.updateMany({
    where: { id: shift.id, tenantId },
    data: { status: "COVER_OFFERED" },
  });

  await dispatchWhatsAppMessage({
    tenantId,
    customerPhone: bestCandidate.phone,
    customerName: bestCandidate.name,
    senderType: "SYSTEM",
    toolUsed: "sick_call_cover_offer",
    body: messageText,
  });

  return {
    shiftId: shift.id,
    coverRequestId: coverReq.id,
    coverOfferedTo: bestCandidate.name,
    escalated: false,
  };
}

export async function acceptShiftCover(tenantId: string, coverRequestId: string) {
  const [tenant, req] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.shiftCoverRequest.findFirst({
      where: { id: coverRequestId, tenantId },
      include: { shift: true, candidateStaff: true },
    }),
  ]);

  if (!tenant || !req) throw new Error("Cover request not found for tenant.");

  await prisma.$transaction(async (tx) => {
    await tx.shiftCoverRequest.updateMany({
      where: { id: req.id, tenantId },
      data: { status: "ACCEPTED", respondedAt: new Date() },
    });
    await tx.shift.updateMany({
      where: { id: req.shiftId, tenantId },
      data: {
        status: "COVERED",
        coveredByStaffId: req.candidateStaffId,
      },
    });
    await tx.actionItem.updateMany({
      where: {
        tenantId,
        targetEntityType: "Shift",
        targetEntityId: req.shiftId,
        status: "PENDING",
      },
      data: { status: "RESOLVED", resolvedAt: new Date() },
    });
  });

  await dispatchWhatsAppMessage({
    tenantId,
    customerPhone: req.candidateStaff.phone,
    customerName: req.candidateStaff.name,
    senderType: "SYSTEM",
    toolUsed: "sick_call_cover_confirmed",
    body: `Confirmed! Thanks ${req.candidateStaff.name} — you're scheduled for ${req.shift.startTime}–${req.shift.endTime} at ${tenant.name}.`,
  });

  return prisma.shift.findFirst({
    where: { id: req.shiftId, tenantId },
    include: { staffMember: true, coverRequests: true },
  });
}
