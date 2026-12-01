import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handleInboundWhatsAppMessage } from "@/lib/ai/booking-agent";

const sandboxInboundSchema = z.object({
  tenantSlug: z.string().min(1),
  fromPhone: z.string().min(4),
  fromName: z.string().default("Guest"),
  body: z.string().min(1),
});

interface MetaCloudPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
        messages?: Array<{
          from?: string;
          type?: string;
          text?: { body?: string };
        }>;
      };
    }>;
  }>;
}

function verifyMetaHubSignature(rawBody: string, signatureHeader: string | null): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!appSecret) return true;
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;

  const expected =
    "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token");
  const challenge = req.nextUrl.searchParams.get("hub.challenge");

  if (mode === "subscribe" && challenge) {
    const matching = await prisma.tenantSettings.findFirst({
      where: { whatsappVerifyToken: token ?? "" },
    });
    if (matching || (process.env.WHATSAPP_VERIFY_TOKEN && token === process.env.WHATSAPP_VERIFY_TOKEN)) {
      return new NextResponse(challenge, { status: 200 });
    }
    return NextResponse.json({ ok: false, error: "Invalid verify token" }, { status: 403 });
  }

  return NextResponse.json({ ok: true, status: "WhatsApp Webhook Active" });
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload" }, { status: 400 });
  }

  // 1. Meta WhatsApp Cloud API format (entry[].changes[].value.messages[])
  const meta = json as MetaCloudPayload;
  if (Array.isArray(meta?.entry)) {
    if (!verifyMetaHubSignature(rawBody, req.headers.get("x-hub-signature-256"))) {
      return NextResponse.json({ ok: false, error: "Invalid WhatsApp webhook signature" }, { status: 401 });
    }

    const changeValue = meta.entry[0]?.changes?.[0]?.value;
    const phoneNumberId = changeValue?.metadata?.phone_number_id;
    const msg = changeValue?.messages?.[0];
    const bodyText = msg?.text?.body?.trim();

    if (!phoneNumberId || !msg?.from || !bodyText) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const settings = await prisma.tenantSettings.findFirst({
      where: { whatsappPhoneNumberId: phoneNumberId },
      select: { tenantId: true },
    });
    if (!settings) {
      return NextResponse.json({ ok: false, error: "No tenant mapped to WhatsApp Phone ID" }, { status: 404 });
    }

    const senderName = changeValue?.contacts?.[0]?.profile?.name ?? "Guest";
    const result = await handleInboundWhatsAppMessage({
      tenantId: settings.tenantId,
      customerPhone: msg.from,
      customerName: senderName,
      body: bodyText,
    });
    return NextResponse.json({ ok: true, data: result });
  }

  // 2. Sandbox / direct simulator payload format
  const parsed = sandboxInboundSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid WhatsApp webhook payload" }, { status: 400 });
  }

  const tenant = await prisma.tenant.findUnique({ where: { slug: parsed.data.tenantSlug } });
  if (!tenant) {
    return NextResponse.json({ ok: false, error: "Tenant not found" }, { status: 404 });
  }

  const result = await handleInboundWhatsAppMessage({
    tenantId: tenant.id,
    customerPhone: parsed.data.fromPhone,
    customerName: parsed.data.fromName,
    body: parsed.data.body,
  });

  return NextResponse.json({ ok: true, data: result });
}
