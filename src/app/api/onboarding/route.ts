import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSessionCookieOptions, SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth";
import { checkRateLimit, extractClientIp } from "@/lib/rate-limit";

const onboardingSchema = z.object({
  venueName: z.string().min(2),
  venueType: z.enum(["CAFE", "BISTRO", "RESTAURANT"]),
  currency: z.string().min(3).max(4),
  currencySymbol: z.string().min(1).max(4),
  timezone: z.string().min(2),
  address: z.string().min(4),
  mapsUrl: z.string().url(),
  googleReviewUrl: z.string().url(),
  ownerName: z.string().min(2),
  ownerEmail: z.string().email(),
  ownerPassword: z.string().min(6),
  tableCount: z.number().int().min(2).max(24).default(6),
  enabledChannels: z.array(z.string()).min(1),
  whatsappMode: z.enum(["SANDBOX", "CLOUD_API"]).default("SANDBOX"),
  sampleItemName: z.string().min(2),
  sampleItemPrice: z.number().positive(),
  supplierName: z.string().min(2),
  supplierPhone: z.string().min(4),
});

export async function POST(req: Request) {
  try {
    const ip = extractClientIp(req);
    const limit = checkRateLimit(`onboarding:${ip}`, 5, 15 * 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many onboarding requests. Please try again shortly." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = await req.json();
    const parsed = onboardingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Please check all onboarding fields." },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const baseSlug = d.venueName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const slug = `${baseSlug}-${Math.floor(100 + Math.random() * 900)}`;

    const normalizedEmail = d.ownerEmail.trim().toLowerCase();
    const existingEmail = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existingEmail) {
      return NextResponse.json(
        { ok: false, error: "An account with this email already exists." },
        { status: 409 },
      );
    }

    const passwordHash = await bcrypt.hash(d.ownerPassword, 10);

    const created = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: d.venueName,
          slug,
          venueType: d.venueType,
          currency: d.currency,
          currencySymbol: d.currencySymbol,
          timezone: d.timezone,
          address: d.address,
          mapsUrl: d.mapsUrl,
          googleReviewUrl: d.googleReviewUrl,
          settings: {
            create: {
              autopilotEnabled: true,
              whatsappMode: d.whatsappMode,
              enabledChannels: d.enabledChannels,
            },
          },
        },
      });

      const owner = await tx.user.create({
        data: {
          tenantId: tenant.id,
          name: d.ownerName,
          email: normalizedEmail,
          passwordHash,
          role: "OWNER",
          memberships: {
            create: {
              tenantId: tenant.id,
              role: "OWNER",
              isDefault: true,
              isActive: true,
            },
          },
        },
      });

      const zones = ["WINDOW", "INDOOR", "PATIO"] as const;
      await tx.floorTable.createMany({
        data: Array.from({ length: d.tableCount }, (_, i) => ({
          tenantId: tenant.id,
          code: `T${i + 1}`,
          zone: zones[i % 3]!,
          capacity: i % 3 === 2 ? 6 : i % 2 === 0 ? 4 : 2,
          posX: i % 4,
          posY: Math.floor(i / 4),
        })),
      });

      const supplier = await tx.supplier.create({
        data: {
          tenantId: tenant.id,
          name: d.supplierName,
          contactName: d.supplierName,
          phone: d.supplierPhone,
        },
      });

      const ingredient = await tx.ingredient.create({
        data: {
          tenantId: tenant.id,
          supplierId: supplier.id,
          name: "House Signature Base",
          unit: "kg",
          currentStock: 12,
          parLevel: 20,
          reorderThresholdPct: 25,
          packSize: 5,
          unitCost: 12,
        },
      });

      const menuItem = await tx.menuItem.create({
        data: {
          tenantId: tenant.id,
          name: d.sampleItemName,
          category: "Mains",
          price: d.sampleItemPrice,
          description: "Signature dish configured during onboarding.",
        },
      });

      await tx.recipeBomItem.create({
        data: {
          tenantId: tenant.id,
          menuItemId: menuItem.id,
          ingredientId: ingredient.id,
          quantityPerUnit: 0.25,
        },
      });

      await tx.dailyBriefSnapshot.create({
        data: {
          tenantId: tenant.id,
          briefDate: new Date(),
          greeting: `Good morning, ${d.ownerName.split(" ")[0]}`,
          coversBooked: 12,
          usualCovers: 10,
          totalOrders: 4,
          totalSales: d.sampleItemPrice * 4,
          channelSplitJson: { DIRECT_WEB: d.sampleItemPrice * 4 },
          moduleHealthJson: {
            reservations: { status: "Active", detail: `${d.tableCount} tables ready` },
            orders: { status: "Active", detail: "Direct storefront live" },
            noShow: { status: "Active", detail: "2h pings armed" },
            reviews: { status: "Active", detail: "9 AM routing armed" },
            promos: { status: "Active", detail: "Forecast monitoring" },
            inventory: { status: "Active", detail: "BOM tracking active" },
            roster: { status: "Active", detail: "Ready for shifts" },
          },
        },
      });

      return { tenant, owner };
    }, { maxWait: 10000, timeout: 30000 });

    const token = signSessionToken({
      userId: created.owner.id,
      homeTenantId: created.tenant.id,
      activeTenantId: created.tenant.id,
      role: "OWNER",
      name: created.owner.name,
      email: created.owner.email,
    });

    const res = NextResponse.json({
      ok: true,
      data: { tenant: created.tenant, owner: { id: created.owner.id, email: created.owner.email } },
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions(req));
    return res;
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Onboarding failed" },
      { status: 500 },
    );
  }
}
