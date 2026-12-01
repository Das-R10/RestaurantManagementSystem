import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";
import { runTenantJob, type ScheduledJobName } from "@/lib/jobs/runner";

export const maxDuration = 60;

const jobNameEnum = z.enum([
  "pre-booking-confirmations",
  "waitlist-cascade",
  "next-morning-reviews",
  "quiet-day-promo-check",
  "morning-brief-generator",
]);

const jobSchema = z.object({
  jobName: jobNameEnum,
  tenantId: z.string().optional(),
});

const CRON_IDEMPOTENCY_WINDOW_MINUTES: Record<ScheduledJobName, number> = {
  "pre-booking-confirmations": 10,
  "waitlist-cascade": 10,
  "next-morning-reviews": 60 * 12,
  "quiet-day-promo-check": 60 * 12,
  "morning-brief-generator": 60 * 12,
};

function verifyCronSecret(req: Request): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) return false;

  const bearer = req.headers.get("authorization");
  const headerSecret = req.headers.get("x-cron-secret");
  const candidate =
    bearer && bearer.toLowerCase().startsWith("bearer ")
      ? bearer.slice(7).trim()
      : headerSecret?.trim();

  if (!candidate) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function executeScheduledJob(
  jobName: ScheduledJobName,
  options: { tenantId?: string; fromCron: boolean },
) {
  const tenants = options.tenantId
    ? await prisma.tenant.findMany({ where: { id: options.tenantId, isActive: true } })
    : await prisma.tenant.findMany({ where: { isActive: true } });

  const idempotencyWindowMinutes = options.fromCron
    ? CRON_IDEMPOTENCY_WINDOW_MINUTES[jobName]
    : undefined;

  const results = [];
  for (const t of tenants) {
    results.push(await runTenantJob(t.id, jobName, { idempotencyWindowMinutes }));
  }
  return results;
}

/**
 * Vercel Cron invokes routes via HTTP GET with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: NextRequest) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized cron invocation" }, { status: 401 });
  }

  const parsed = jobNameEnum.safeParse(req.nextUrl.searchParams.get("jobName"));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Valid jobName query parameter is required" }, { status: 400 });
  }

  const tenantId = req.nextUrl.searchParams.get("tenantId") ?? undefined;
  const results = await executeScheduledJob(parsed.data, { tenantId, fromCron: true });
  return NextResponse.json({ ok: true, data: results });
}

export async function POST(req: Request) {
  const isValidCron = verifyCronSecret(req);

  let authorizedTenantId: string | undefined;
  if (!isValidCron) {
    const auth = await requireApiAuth(["SUPER_ADMIN", "OWNER", "MANAGER"]);
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
    }
    authorizedTenantId = auth.ctx.tenantId;
  }

  const body = await req.json();
  const parsed = jobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid job request" }, { status: 400 });
  }

  if (authorizedTenantId) {
    const res = await runTenantJob(authorizedTenantId, parsed.data.jobName);
    return NextResponse.json({ ok: true, data: [res] });
  }

  const results = await executeScheduledJob(parsed.data.jobName, {
    tenantId: parsed.data.tenantId,
    fromCron: true,
  });
  return NextResponse.json({ ok: true, data: results });
}
