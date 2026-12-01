import { prisma } from "@/lib/db";
import { sendPreBookingPings, processNoShowTimeoutAndBackfill } from "@/lib/services/reservations";
import { sendNextMorningCheckIns } from "@/lib/services/reviews";
import { detectDemandDipsAndDraftPromo } from "@/lib/services/promos";
import { generateMorningBrief } from "@/lib/services/morning-brief";

export type ScheduledJobName =
  | "pre-booking-confirmations"
  | "waitlist-cascade"
  | "next-morning-reviews"
  | "quiet-day-promo-check"
  | "morning-brief-generator";

export interface RunTenantJobOptions {
  /** Skip re-running if a SUCCESS log already exists within this many minutes (for cron retries). */
  idempotencyWindowMinutes?: number;
}

export async function runTenantJob(
  tenantId: string,
  jobName: ScheduledJobName,
  options: RunTenantJobOptions = {},
) {
  if (options.idempotencyWindowMinutes && options.idempotencyWindowMinutes > 0) {
    const windowStart = new Date(Date.now() - options.idempotencyWindowMinutes * 60_000);
    const recentRun = await prisma.jobRunLog.findFirst({
      where: {
        tenantId,
        jobName,
        status: "SUCCESS",
        createdAt: { gte: windowStart },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, summary: true, itemsProcessed: true },
    });
    if (recentRun) {
      return {
        jobName,
        summary: `Skipped duplicate scheduled execution: ${recentRun.summary}`,
        itemsProcessed: 0,
        deduplicated: true,
      };
    }
  }

  let summary = "";
  let itemsProcessed = 0;

  switch (jobName) {
    case "pre-booking-confirmations": {
      const res = await sendPreBookingPings(tenantId);
      itemsProcessed = res.pingedCount;
      summary = `Sent ${res.pingedCount} pre-booking WhatsApp confirmations.`;
      break;
    }
    case "waitlist-cascade": {
      const res = await processNoShowTimeoutAndBackfill(tenantId);
      itemsProcessed = res.processedCount;
      summary = `Processed ${res.processedCount} no-show timeout(s) and triggered waitlist offers.`;
      break;
    }
    case "next-morning-reviews": {
      const res = await sendNextMorningCheckIns(tenantId);
      itemsProcessed = res.sentCount;
      summary = `Sent ${res.sentCount} 9:00 AM post-dining check-in messages.`;
      break;
    }
    case "quiet-day-promo-check": {
      const res = await detectDemandDipsAndDraftPromo(tenantId);
      itemsProcessed = res.dipDetected ? 1 : 0;
      summary = res.dipDetected
        ? `Detected ${res.dip?.dipPct}% covers dip and prepared promo campaign.`
        : "No demand dips exceeded threshold.";
      break;
    }
    case "morning-brief-generator": {
      await generateMorningBrief(tenantId);
      itemsProcessed = 1;
      summary = "Generated fresh 7:00 AM Morning Brief snapshot.";
      break;
    }
  }

  await prisma.jobRunLog.create({
    data: {
      tenantId,
      jobName,
      status: "SUCCESS",
      summary,
      itemsProcessed,
    },
  });

  return { jobName, summary, itemsProcessed, deduplicated: false };
}
