import path from "node:path";
import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

export type SeedDbClient = PrismaClient | Prisma.TransactionClient;

export interface DemoUserSpec {
  employeeCode: string;
  email: string;
  name: string;
  role: UserRole;
  phone?: string;
  section?: string;
  maxDiscountPct: number;
  canMergeTables: boolean;
  canProcessRefunds: boolean;
  canReopenKds: boolean;
}

const BREW_SETTINGS = {
  autopilotEnabled: true,
  autoConfirmReservations: true,
  autoBackfillWaitlist: true,
  autoRoutePositiveReviews: true,
  autoSendDipPromos: false,
  autoCreateDraftPOs: true,
  autoFillSickCalls: true,
  keepPublicReviewLinkVisible: true,
  preBookingPingHours: 2,
  noShowGraceMinutes: 45,
  reviewCheckInHour: 9,
  dipThresholdPct: 25,
  tableTurnoverMinutes: 90,
  serviceOpenHour: 8,
  serviceCloseHour: 23,
  peakDays: ["FRI", "SAT", "SUN"],
  whatsappMode: "SANDBOX",
  enabledChannels: ["SWIGGY", "ZOMATO", "DIRECT_WEB"],
  webhookSecret: "whsec_brew_crumb_demo",
};

const BREW_OWNER_SPEC: DemoUserSpec = {
  employeeCode: "EMP-BC-O1",
  email: "aarav@brewandcrumb.in",
  name: "Aarav Mehta",
  role: "OWNER",
  phone: "+91 98450 10001",
  maxDiscountPct: 50,
  canMergeTables: true,
  canProcessRefunds: true,
  canReopenKds: true,
};

const BREW_EXTRA_USERS: DemoUserSpec[] = [
  {
    employeeCode: "EMP-SA-01",
    email: "admin@tableops.ai",
    name: "Platform Admin",
    role: "SUPER_ADMIN",
    maxDiscountPct: 50,
    canMergeTables: true,
    canProcessRefunds: true,
    canReopenKds: true,
    section: undefined,
  },
  {
    employeeCode: "EMP-BC-M1",
    email: "meera@brewandcrumb.in",
    name: "Meera Nair",
    role: "MANAGER",
    maxDiscountPct: 25,
    canMergeTables: true,
    canProcessRefunds: false,
    canReopenKds: true,
    section: "ALL",
  },
  {
    employeeCode: "EMP-BC-K1",
    email: "kitchen@brewandcrumb.in",
    name: "Chef Vikram",
    role: "KITCHEN_STAFF",
    maxDiscountPct: 0,
    canMergeTables: false,
    canProcessRefunds: false,
    canReopenKds: true,
    section: "MAIN_KITCHEN",
  },
  {
    employeeCode: "EMP-BC-W1",
    email: "waiter@brewandcrumb.in",
    name: "Rohan Das",
    role: "WAITER",
    maxDiscountPct: 5,
    canMergeTables: true,
    canProcessRefunds: false,
    canReopenKds: false,
    section: "INDOOR",
  },
  {
    employeeCode: "EMP-BC-H1",
    email: "host@brewandcrumb.in",
    name: "Priya Menon",
    role: "HOST",
    maxDiscountPct: 0,
    canMergeTables: false,
    canProcessRefunds: false,
    canReopenKds: false,
    section: "RECEPTION",
  },
];

const RASA_SETTINGS = {
  autopilotEnabled: true,
  autoConfirmReservations: true,
  autoBackfillWaitlist: true,
  autoRoutePositiveReviews: true,
  autoSendDipPromos: false,
  autoCreateDraftPOs: true,
  autoFillSickCalls: true,
  keepPublicReviewLinkVisible: true,
  preBookingPingHours: 2,
  noShowGraceMinutes: 45,
  reviewCheckInHour: 9,
  dipThresholdPct: 25,
  tableTurnoverMinutes: 90,
  serviceOpenHour: 10,
  serviceCloseHour: 23,
  peakDays: ["FRI", "SAT"],
  whatsappMode: "SANDBOX",
  enabledChannels: ["GRABFOOD", "FOODPANDA", "DIRECT_WEB"],
  webhookSecret: "whsec_bistro_rasa_demo",
};

const RASA_OWNER_SPEC: DemoUserSpec = {
  employeeCode: "EMP-BR-O1",
  email: "wei@bistrorasa.sg",
  name: "Chef Wei Lin",
  role: "OWNER",
  maxDiscountPct: 50,
  canMergeTables: true,
  canProcessRefunds: true,
  canReopenKds: true,
};

const RASA_EXTRA_USERS: DemoUserSpec[] = [
  {
    employeeCode: "EMP-BR-M1",
    email: "nadia@bistrorasa.sg",
    name: "Nadia Tan",
    role: "MANAGER",
    maxDiscountPct: 20,
    canMergeTables: true,
    canProcessRefunds: false,
    canReopenKds: true,
  },
  {
    employeeCode: "EMP-BR-W1",
    email: "waiter@bistrorasa.sg",
    name: "Kevin Lim",
    role: "WAITER",
    maxDiscountPct: 5,
    canMergeTables: true,
    canProcessRefunds: false,
    canReopenKds: false,
  },
  {
    employeeCode: "EMP-BR-H1",
    email: "host@bistrorasa.sg",
    name: "Siti Rahman",
    role: "HOST",
    maxDiscountPct: 0,
    canMergeTables: false,
    canProcessRefunds: false,
    canReopenKds: false,
  },
];

export async function ensureDemoUser(
  tx: SeedDbClient,
  tenantId: string,
  passwordHash: string,
  spec: DemoUserSpec,
) {
  const normalizedEmail = spec.email.trim().toLowerCase();
  const normalizedCode = spec.employeeCode.trim().toUpperCase();

  // Check global email and tenant-scoped employeeCode independently to avoid ambiguous OR matches.
  const userByEmail = await tx.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, name: true, tenantId: true, employeeCode: true, role: true },
  });

  const userByCode = await tx.user.findUnique({
    where: {
      tenantId_employeeCode: {
        tenantId,
        employeeCode: normalizedCode,
      },
    },
    select: { id: true, name: true, tenantId: true, email: true, role: true },
  });

  if (userByEmail) {
    if (userByEmail.tenantId !== tenantId) {
      console.warn(
        `[seed] Skipping demo user "${normalizedEmail}" (${normalizedCode}) for tenant ${tenantId}: email already belongs to another tenant (${userByEmail.tenantId}).`,
      );
      return null;
    }

    if (userByCode && userByCode.id !== userByEmail.id) {
      console.warn(
        `[seed] Skipping demo user "${normalizedEmail}" (${normalizedCode}) for tenant ${tenantId}: email and employeeCode resolve to different user records.`,
      );
      return null;
    }

    if (userByEmail.employeeCode && userByEmail.employeeCode.trim().toUpperCase() !== normalizedCode) {
      console.warn(
        `[seed] Skipping demo user "${normalizedEmail}" (${normalizedCode}) for tenant ${tenantId}: existing user has a different employeeCode (${userByEmail.employeeCode}).`,
      );
      return null;
    }

    // Never attach a SUPER_ADMIN via TenantMembership and never overwrite existing credentials/memberships.
    console.warn(
      `[seed] Demo user "${normalizedEmail}" already exists in tenant ${tenantId}; preserving existing user and memberships.`,
    );
    return { id: userByEmail.id, name: userByEmail.name };
  }

  if (userByCode) {
    console.warn(
      `[seed] Skipping demo user "${normalizedEmail}" (${normalizedCode}) for tenant ${tenantId}: employeeCode ${normalizedCode} is already assigned to "${userByCode.email}".`,
    );
    return null;
  }

  return tx.user.create({
    data: {
      tenantId,
      employeeCode: normalizedCode,
      email: normalizedEmail,
      name: spec.name,
      passwordHash,
      role: spec.role,
      profile: {
        create: {
          tenantId,
          phone: spec.phone,
          section: spec.section,
          maxDiscountPct: spec.maxDiscountPct,
          canMergeTables: spec.canMergeTables,
          canProcessRefunds: spec.canProcessRefunds,
          canReopenKds: spec.canReopenKds,
        },
      },
      // Never attach SUPER_ADMIN accounts to tenant memberships; platform switching works globally.
      ...(spec.role === "SUPER_ADMIN"
        ? {}
        : {
            memberships: {
              create: { tenantId, role: spec.role, isDefault: true, isActive: true },
            },
          }),
    },
    select: { id: true, name: true },
  });
}

export async function preserveExistingTenant(
  db: SeedDbClient,
  tenantId: string,
  settings: typeof BREW_SETTINGS | typeof RASA_SETTINGS,
) {
  const existingSettings = await db.tenantSettings.findUnique({
    where: { tenantId },
    select: { id: true },
  });

  if (!existingSettings) {
    await db.tenantSettings.create({
      data: {
        tenantId,
        ...settings,
      },
    });
  }
}

function hoursFromNow(hours: number): Date {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function getMondayOfCurrentWeek(): Date {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.setDate(diff));
  monday.setHours(0, 0, 0, 0);
  return monday;
}

export async function seedBrewAndCrumb(
  tx: SeedDbClient,
  passwordHash: string,
  slugOverride = "brew-and-crumb",
) {
  const tenant = await tx.tenant.create({
    data: {
      name: "Brew & Crumb Cafe",
      slug: slugOverride,
      venueType: "CAFE",
      currency: "INR",
      currencySymbol: "₹",
      timezone: "Asia/Kolkata",
      address: "42 Indiranagar 100 Feet Rd, Bengaluru 560038",
      mapsUrl: "https://maps.google.com/?q=Indiranagar+100+Feet+Rd+Bengaluru",
      googleReviewUrl: "https://g.page/r/brew-and-crumb-cafe/review",
      settings: {
        create: BREW_SETTINGS,
      },
    },
  });

  const owner = await ensureDemoUser(tx, tenant.id, passwordHash, BREW_OWNER_SPEC);

  for (const u of BREW_EXTRA_USERS) {
    await ensureDemoUser(tx, tenant.id, passwordHash, u);
  }

  // Floor Tables T1 - T12
  const tableSpecs = [
    { code: "T1", zone: "WINDOW", capacity: 2, posX: 0, posY: 0, status: "SEATED" },
    { code: "T2", zone: "WINDOW", capacity: 2, posX: 1, posY: 0, status: "CONFIRMED" },
    { code: "T3", zone: "WINDOW", capacity: 4, posX: 2, posY: 0, status: "AVAILABLE" },
    { code: "T4", zone: "INDOOR", capacity: 4, posX: 0, posY: 1, status: "CONFIRMED" },
    { code: "T5", zone: "INDOOR", capacity: 4, posX: 1, posY: 1, status: "HELD" },
    { code: "T6", zone: "INDOOR", capacity: 6, posX: 2, posY: 1, status: "AVAILABLE" },
    { code: "T7", zone: "INDOOR", capacity: 2, posX: 3, posY: 1, status: "CONFIRMED" },
    { code: "T8", zone: "PATIO", capacity: 4, posX: 0, posY: 2, status: "AVAILABLE" },
    { code: "T9", zone: "PATIO", capacity: 6, posX: 1, posY: 2, status: "CONFIRMED" },
    { code: "T10", zone: "PATIO", capacity: 4, posX: 2, posY: 2, status: "RELEASED" },
    { code: "T11", zone: "INDOOR", capacity: 8, posX: 3, posY: 0, status: "AVAILABLE" },
    { code: "T12", zone: "PATIO", capacity: 2, posX: 3, posY: 2, status: "AVAILABLE" },
  ] as const;

  const tables = [];
  for (const t of tableSpecs) {
    tables.push(
      await tx.floorTable.create({
        data: { tenantId: tenant.id, ...t },
      }),
    );
  }

  // Customers
  const custAnanya = await tx.customer.create({
    data: {
      tenantId: tenant.id,
      name: "Ananya Rao",
      phone: "+91 98450 11223",
      email: "ananya.rao@example.com",
      segment: "VIP",
      visitCount: 9,
      orderCount: 14,
      totalSpend: 18400,
      lastVisitAt: daysAgo(1),
      favoriteItem: "Signature Nasi Lemak",
    },
  });

  const custRohan = await tx.customer.create({
    data: {
      tenantId: tenant.id,
      name: "Rohan Kulkarni",
      phone: "+91 98450 22334",
      segment: "REGULAR",
      visitCount: 4,
      orderCount: 6,
      totalSpend: 6850,
      lastVisitAt: daysAgo(4),
      favoriteItem: "Butter Chicken Rice Bowl",
    },
  });

  const custSarah = await tx.customer.create({
    data: {
      tenantId: tenant.id,
      name: "Sarah Thomas",
      phone: "+91 98450 33445",
      segment: "REGULAR",
      visitCount: 3,
      orderCount: 5,
      totalSpend: 4200,
      lastVisitAt: daysAgo(1),
      favoriteItem: "Iced Oat Latte",
    },
  });

  await tx.customer.createMany({
    data: [
      {
        tenantId: tenant.id,
        name: "Kabir Verma",
        phone: "+91 98450 44556",
        segment: "LUNCH_CROWD",
        visitCount: 6,
        orderCount: 9,
        totalSpend: 7300,
        lastVisitAt: daysAgo(3),
        favoriteItem: "Artisan Avocado Toast",
      },
      {
        tenantId: tenant.id,
        name: "Divya Krishnan",
        phone: "+91 98450 55667",
        segment: "LAPSED",
        visitCount: 2,
        orderCount: 3,
        totalSpend: 2900,
        lastVisitAt: daysAgo(36),
        favoriteItem: "Masala Chai & Croissant Combo",
      },
    ],
  });

  // Reservations
  await tx.reservation.createMany({
    data: [
      {
        tenantId: tenant.id,
        customerId: custAnanya.id,
        floorTableId: tables[3].id, // T4
        guestName: "Ananya Rao",
        guestPhone: "+91 98450 11223",
        partySize: 4,
        reservationAt: hoursFromNow(1.5),
        status: "CONFIRMED",
        source: "WHATSAPP_AI",
        pingSentAt: hoursFromNow(-0.5),
        confirmedAt: hoursFromNow(-0.2),
        notes: "Window or quiet indoor corner preferred",
      },
      {
        tenantId: tenant.id,
        customerId: custRohan.id,
        floorTableId: tables[4].id, // T5
        guestName: "Rohan Kulkarni",
        guestPhone: "+91 98450 22334",
        partySize: 4,
        reservationAt: hoursFromNow(1.75),
        status: "WAITING_CONFIRM",
        source: "WHATSAPP_AI",
        pingSentAt: hoursFromNow(-0.9), // 54 mins ago -> ready for timeout demo
        notes: "Birthday dessert note",
      },
      {
        tenantId: tenant.id,
        floorTableId: tables[8].id, // T9
        guestName: "Siddharth Menon",
        guestPhone: "+91 98450 66778",
        partySize: 6,
        reservationAt: hoursFromNow(2),
        status: "WAITING_CONFIRM",
        source: "WHATSAPP_AI",
        pingSentAt: hoursFromNow(-0.8),
      },
      {
        tenantId: tenant.id,
        floorTableId: tables[1].id, // T2
        guestName: "Neha Kapoor",
        guestPhone: "+91 98450 77889",
        partySize: 2,
        reservationAt: hoursFromNow(3),
        status: "CONFIRMED",
        source: "MANUAL",
        confirmedAt: hoursFromNow(-2),
      },
      {
        tenantId: tenant.id,
        floorTableId: tables[0].id, // T1
        guestName: "Arjun Shetty",
        guestPhone: "+91 98450 88990",
        partySize: 2,
        reservationAt: hoursFromNow(-0.5),
        status: "SEATED",
        source: "WHATSAPP_AI",
        confirmedAt: hoursFromNow(-2),
      },
    ],
  });

  // Waitlist
  await tx.waitlistEntry.createMany({
    data: [
      {
        tenantId: tenant.id,
        guestName: "Priya Deshmukh",
        guestPhone: "+91 98801 11122",
        partySize: 4,
        desiredTime: hoursFromNow(1.75),
        status: "WAITING",
        notes: "Flexible indoor or patio",
      },
      {
        tenantId: tenant.id,
        guestName: "Devansh Joshi",
        guestPhone: "+91 98801 22233",
        partySize: 6,
        desiredTime: hoursFromNow(2),
        status: "WAITING",
        notes: "Team dinner",
      },
    ],
  });

  // WhatsApp Conversation Threads
  const thread1 = await tx.conversationThread.create({
    data: {
      tenantId: tenant.id,
      customerPhone: "+91 98450 11223",
      customerName: "Ananya Rao",
      autopilotEnabled: true,
      lastMessageAt: hoursFromNow(-0.2),
    },
  });
  await tx.conversationMessage.createMany({
    data: [
      {
        tenantId: tenant.id,
        threadId: thread1.id,
        direction: "INBOUND",
        senderType: "GUEST",
        body: "Hi! Table for 4 tonight around 8pm?",
        createdAt: hoursFromNow(-3),
      },
      {
        tenantId: tenant.id,
        threadId: thread1.id,
        direction: "OUTBOUND",
        senderType: "AI_AGENT",
        toolUsed: "hold_best_fit_table -> create_reservation",
        body: "Confirmed! Table T4 for 4 pax is booked tonight at 8:00 PM at Brew & Crumb Cafe. Directions: https://maps.google.com/?q=Indiranagar+100+Feet+Rd+Bengaluru",
        createdAt: hoursFromNow(-2.98),
      },
      {
        tenantId: tenant.id,
        threadId: thread1.id,
        direction: "OUTBOUND",
        senderType: "SYSTEM",
        body: "Hi Ananya! Quick check-in 2h before your 8:00 PM table (T4, 4 pax). Reply YES to confirm or CANCEL to release.",
        createdAt: hoursFromNow(-0.5),
      },
      {
        tenantId: tenant.id,
        threadId: thread1.id,
        direction: "INBOUND",
        senderType: "GUEST",
        body: "YES, we're on our way!",
        createdAt: hoursFromNow(-0.2),
      },
    ],
  });

  const thread2 = await tx.conversationThread.create({
    data: {
      tenantId: tenant.id,
      customerPhone: "+91 98450 22334",
      customerName: "Rohan Kulkarni",
      autopilotEnabled: true,
      lastMessageAt: hoursFromNow(-0.9),
    },
  });
  await tx.conversationMessage.createMany({
    data: [
      {
        tenantId: tenant.id,
        threadId: thread2.id,
        direction: "OUTBOUND",
        senderType: "SYSTEM",
        body: "Hi Rohan! Reminder for your Table T5 (4 pax) tonight. Please reply YES to keep your hold.",
        createdAt: hoursFromNow(-0.9),
      },
    ],
  });

  // Suppliers
  const supPoultry = await tx.supplier.create({
    data: {
      tenantId: tenant.id,
      name: "Sahyadri Poultry & Dairy",
      contactName: "Mahesh Gowda",
      phone: "+91 98451 50001",
      email: "orders@sahyadridairy.in",
      leadTimeDays: 1,
    },
  });
  const supDry = await tx.supplier.create({
    data: {
      tenantId: tenant.id,
      name: "Deccan Pantry & Roasters",
      contactName: "Farhan Ali",
      phone: "+91 98451 50002",
      email: "supply@deccanroasters.in",
      leadTimeDays: 2,
    },
  });

  // Ingredients
  const ingChicken = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supPoultry.id,
      name: "Chicken Thigh",
      unit: "kg",
      currentStock: 4.0,
      parLevel: 25.0, // 16%
      reorderThresholdPct: 25,
      packSize: 5,
      unitCost: 320,
      lastDeductedAt: hoursFromNow(-0.3),
    },
  });
  const ingCoconut = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supPoultry.id,
      name: "Coconut Milk",
      unit: "L",
      currentStock: 3.3,
      parLevel: 15.0, // 22%
      reorderThresholdPct: 25,
      packSize: 3,
      unitCost: 190,
      lastDeductedAt: hoursFromNow(-0.3),
    },
  });
  const ingRice = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supDry.id,
      name: "Aged Basmati Rice",
      unit: "kg",
      currentStock: 24.6,
      parLevel: 30.0, // 82%
      reorderThresholdPct: 25,
      packSize: 10,
      unitCost: 140,
      lastDeductedAt: hoursFromNow(-0.3),
    },
  });
  const ingEggs = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supPoultry.id,
      name: "Free-Range Eggs",
      unit: "pcs",
      currentStock: 77,
      parLevel: 120, // 64%
      reorderThresholdPct: 25,
      packSize: 30,
      unitCost: 9,
      lastDeductedAt: hoursFromNow(-1),
    },
  });
  const ingSambal = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supDry.id,
      name: "House Sambal Paste",
      unit: "kg",
      currentStock: 4.5,
      parLevel: 10.0, // 45%
      reorderThresholdPct: 25,
      packSize: 2,
      unitCost: 260,
      lastDeductedAt: hoursFromNow(-0.3),
    },
  });
  const ingEspresso = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supDry.id,
      name: "Single-Origin Arabica Beans",
      unit: "kg",
      currentStock: 7.2,
      parLevel: 10.0, // 72%
      reorderThresholdPct: 25,
      packSize: 2,
      unitCost: 1100,
    },
  });
  const ingOatMilk = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supPoultry.id,
      name: "Barista Oat Milk",
      unit: "L",
      currentStock: 14.0,
      parLevel: 24.0, // 58%
      reorderThresholdPct: 25,
      packSize: 6,
      unitCost: 240,
    },
  });

  // Menu Items & BOM
  const menuNasi = await tx.menuItem.create({
    data: {
      tenantId: tenant.id,
      name: "Signature Nasi Lemak",
      category: "Mains",
      price: 420,
      description: "Fragrant coconut rice, spiced fried chicken thigh, house sambal & crispy anchovies.",
      modifiersJson: ["Extra Sambal (+₹40)", "Double Egg (+₹50)", "Less Spicy"],
    },
  });
  const menuButterChicken = await tx.menuItem.create({
    data: {
      tenantId: tenant.id,
      name: "Butter Chicken Rice Bowl",
      category: "Mains",
      price: 460,
      description: "Char-grilled chicken thigh in velvety tomato makhani gravy over aged basmati.",
      modifiersJson: ["Extra Gravy", "Add Fried Egg (+₹40)"],
    },
  });
  const menuOatLatte = await tx.menuItem.create({
    data: {
      tenantId: tenant.id,
      name: "Iced Oat Latte",
      category: "Coffee & Drinks",
      price: 260,
      description: "Double ristretto of Chikmagalur Arabica over chilled barista oat milk.",
      modifiersJson: ["Extra Espresso Shot (+₹60)", "Sugar-Free Vanilla"],
    },
  });
  const menuChaiCombo = await tx.menuItem.create({
    data: {
      tenantId: tenant.id,
      name: "Lunch Curry & Coffee Combo",
      category: "Combos",
      price: 499,
      description: "Midday set combo: Signature Nasi Lemak + Iced Oat Latte.",
      modifiersJson: ["Hot Latte Swap"],
    },
  });

  await tx.recipeBomItem.createMany({
    data: [
      { tenantId: tenant.id, menuItemId: menuNasi.id, ingredientId: ingChicken.id, quantityPerUnit: 0.22 },
      { tenantId: tenant.id, menuItemId: menuNasi.id, ingredientId: ingCoconut.id, quantityPerUnit: 0.15 },
      { tenantId: tenant.id, menuItemId: menuNasi.id, ingredientId: ingRice.id, quantityPerUnit: 0.18 },
      { tenantId: tenant.id, menuItemId: menuNasi.id, ingredientId: ingEggs.id, quantityPerUnit: 1 },
      { tenantId: tenant.id, menuItemId: menuNasi.id, ingredientId: ingSambal.id, quantityPerUnit: 0.06 },
      { tenantId: tenant.id, menuItemId: menuButterChicken.id, ingredientId: ingChicken.id, quantityPerUnit: 0.24 },
      { tenantId: tenant.id, menuItemId: menuButterChicken.id, ingredientId: ingRice.id, quantityPerUnit: 0.2 },
      { tenantId: tenant.id, menuItemId: menuOatLatte.id, ingredientId: ingEspresso.id, quantityPerUnit: 0.02 },
      { tenantId: tenant.id, menuItemId: menuOatLatte.id, ingredientId: ingOatMilk.id, quantityPerUnit: 0.22 },
      { tenantId: tenant.id, menuItemId: menuChaiCombo.id, ingredientId: ingChicken.id, quantityPerUnit: 0.2 },
      { tenantId: tenant.id, menuItemId: menuChaiCombo.id, ingredientId: ingRice.id, quantityPerUnit: 0.18 },
      { tenantId: tenant.id, menuItemId: menuChaiCombo.id, ingredientId: ingOatMilk.id, quantityPerUnit: 0.2 },
    ],
  });

  // Draft Purchase Order
  const draftPo = await tx.purchaseOrder.create({
    data: {
      tenantId: tenant.id,
      supplierId: supPoultry.id,
      poNumber: "PO-108",
      status: "DRAFT",
      totalEstimatedCost: 8680,
      notes: "Auto-drafted: Chicken Thigh (16%) & Coconut Milk (22%) below 25% threshold.",
      items: {
        create: [
          {
            tenantId: tenant.id,
            ingredientId: ingChicken.id,
            quantity: 20,
            unit: "kg",
            estimatedCost: 6400,
          },
          {
            tenantId: tenant.id,
            ingredientId: ingCoconut.id,
            quantity: 12,
            unit: "L",
            estimatedCost: 2280,
          },
        ],
      },
    },
  });

  // Orders across Swiggy, Zomato, Direct Web
  await tx.order.create({
    data: {
      tenantId: tenant.id,
      orderNumber: "#1042",
      channel: "SWIGGY",
      customerName: "Karthik Nair",
      customerPhone: "+91 99001 12345",
      deliveryAddress: "12th Main HAL 2nd Stage, Bengaluru",
      fulfillmentType: "DELIVERY",
      status: "NEW",
      subtotal: 1100,
      total: 1100,
      pickupEta: hoursFromNow(0.35),
      items: {
        create: [
          {
            tenantId: tenant.id,
            menuItemId: menuNasi.id,
            itemName: "Signature Nasi Lemak",
            quantity: 2,
            unitPrice: 420,
            modifiers: "Extra sambal",
          },
          {
            tenantId: tenant.id,
            menuItemId: menuOatLatte.id,
            itemName: "Iced Oat Latte",
            quantity: 1,
            unitPrice: 260,
          },
        ],
      },
    },
  });

  await tx.order.create({
    data: {
      tenantId: tenant.id,
      orderNumber: "#1043",
      channel: "ZOMATO",
      customerName: "Sanya Malhotra",
      customerPhone: "+91 99001 54321",
      deliveryAddress: "Domlur Layout 2nd Cross",
      fulfillmentType: "DELIVERY",
      status: "PREPARING",
      subtotal: 920,
      total: 920,
      pickupEta: hoursFromNow(0.25),
      bomDeducted: true,
      items: {
        create: [
          {
            tenantId: tenant.id,
            menuItemId: menuButterChicken.id,
            itemName: "Butter Chicken Rice Bowl",
            quantity: 2,
            unitPrice: 460,
            modifiers: "Extra gravy",
          },
        ],
      },
    },
  });

  await tx.order.create({
    data: {
      tenantId: tenant.id,
      orderNumber: "#1044",
      channel: "DIRECT_WEB",
      customerId: custSarah.id,
      customerName: "Sarah Thomas",
      customerPhone: "+91 98450 33445",
      fulfillmentType: "PICKUP",
      status: "READY",
      subtotal: 759,
      total: 759,
      pickupEta: hoursFromNow(0.1),
      bomDeducted: true,
      items: {
        create: [
          {
            tenantId: tenant.id,
            menuItemId: menuChaiCombo.id,
            itemName: "Lunch Curry & Coffee Combo",
            quantity: 1,
            unitPrice: 499,
          },
          {
            tenantId: tenant.id,
            menuItemId: menuOatLatte.id,
            itemName: "Iced Oat Latte",
            quantity: 1,
            unitPrice: 260,
          },
        ],
      },
    },
  });

  // Reviews
  await tx.reviewFeedback.createMany({
    data: [
      {
        tenantId: tenant.id,
        customerId: custAnanya.id,
        guestName: "Ananya Rao",
        guestPhone: "+91 98450 11223",
        rating: 5,
        comment: "Nasi Lemak and iced oat latte were incredible as always. Super fast service!",
        sentiment: "POSITIVE",
        routeStatus: "ROUTED_TO_GOOGLE",
        checkInSentAt: daysAgo(1),
        repliedAt: daysAgo(1),
      },
      {
        tenantId: tenant.id,
        customerId: custSarah.id,
        guestName: "Sarah Thomas",
        guestPhone: "+91 98450 33445",
        rating: 5,
        comment: "Loved the patio seating and warm hospitality.",
        sentiment: "POSITIVE",
        routeStatus: "ROUTED_TO_GOOGLE",
        checkInSentAt: daysAgo(2),
        repliedAt: daysAgo(2),
      },
    ],
  });

  const negReview = await tx.reviewFeedback.create({
    data: {
      tenantId: tenant.id,
      guestName: "Vikramaditya Sen",
      guestPhone: "+91 98450 99001",
      rating: 3,
      comment: "Food ok, waited 40 min for mains during peak rush.",
      sentiment: "NEGATIVE",
      routeStatus: "PRIVATE_ESCALATION",
      checkInSentAt: daysAgo(1),
    },
  });

  // Historical Cover Stats (Mon..Sun, with Tuesday Lunch dip)
  const coverRows = [
    { dayIndex: 0, dayLabel: "Mon", daypart: "LUNCH", usualCovers: 52, bookedCovers: 48, projectedCovers: 50, dipPct: 4, isDipFlagged: false },
    { dayIndex: 0, dayLabel: "Mon", daypart: "DINNER", usualCovers: 74, bookedCovers: 68, projectedCovers: 71, dipPct: 4, isDipFlagged: false },
    { dayIndex: 1, dayLabel: "Tue", daypart: "LUNCH", usualCovers: 58, bookedCovers: 28, projectedCovers: 36, dipPct: 38, isDipFlagged: true },
    { dayIndex: 1, dayLabel: "Tue", daypart: "DINNER", usualCovers: 70, bookedCovers: 62, projectedCovers: 66, dipPct: 6, isDipFlagged: false },
    { dayIndex: 2, dayLabel: "Wed", daypart: "LUNCH", usualCovers: 60, bookedCovers: 55, projectedCovers: 58, dipPct: 3, isDipFlagged: false },
    { dayIndex: 2, dayLabel: "Wed", daypart: "DINNER", usualCovers: 78, bookedCovers: 74, projectedCovers: 77, dipPct: 1, isDipFlagged: false },
    { dayIndex: 3, dayLabel: "Thu", daypart: "LUNCH", usualCovers: 64, bookedCovers: 59, projectedCovers: 62, dipPct: 3, isDipFlagged: false },
    { dayIndex: 3, dayLabel: "Thu", daypart: "DINNER", usualCovers: 88, bookedCovers: 84, projectedCovers: 89, dipPct: 0, isDipFlagged: false },
    { dayIndex: 4, dayLabel: "Fri", daypart: "LUNCH", usualCovers: 72, bookedCovers: 70, projectedCovers: 75, dipPct: 0, isDipFlagged: false },
    { dayIndex: 4, dayLabel: "Fri", daypart: "DINNER", usualCovers: 112, bookedCovers: 108, projectedCovers: 116, dipPct: 0, isDipFlagged: false },
    { dayIndex: 5, dayLabel: "Sat", daypart: "LUNCH", usualCovers: 85, bookedCovers: 82, projectedCovers: 88, dipPct: 0, isDipFlagged: false },
    { dayIndex: 5, dayLabel: "Sat", daypart: "DINNER", usualCovers: 124, bookedCovers: 121, projectedCovers: 128, dipPct: 0, isDipFlagged: false },
    { dayIndex: 6, dayLabel: "Sun", daypart: "LUNCH", usualCovers: 90, bookedCovers: 84, projectedCovers: 89, dipPct: 1, isDipFlagged: false },
    { dayIndex: 6, dayLabel: "Sun", daypart: "DINNER", usualCovers: 96, bookedCovers: 88, projectedCovers: 92, dipPct: 4, isDipFlagged: false },
  ] as const;

  await tx.historicalCoverStat.createMany({
    data: coverRows.map((c) => ({ tenantId: tenant.id, ...c })),
  });

  // Promo Campaigns (1 Draft for Tuesday dip + 1 historical Sent)
  const draftPromo = await tx.promoCampaign.create({
    data: {
      tenantId: tenant.id,
      title: "Tuesday Lunch Recovery — Curry & Coffee Combo",
      offerText: "Set lunch today only: Signature Nasi Lemak + Iced Oat Latte at ₹499 (reg ₹680). Show this message before 2 PM!",
      promoPriceLabel: "₹499",
      targetSegment: "REGULAR",
      recipientCount: 214,
      status: "DRAFT",
      daypart: "LUNCH",
      dipPctDetected: 38,
      scheduledFor: hoursFromNow(14),
    },
  });

  await tx.promoCampaign.create({
    data: {
      tenantId: tenant.id,
      title: "Rainy Thursday Coffee Hour",
      offerText: "Complimentary cookie with any Iced Oat Latte between 3–6 PM today.",
      promoPriceLabel: "₹260",
      targetSegment: "LUNCH_CROWD",
      recipientCount: 142,
      status: "SENT",
      daypart: "LUNCH",
      dipPctDetected: 27,
      sentAt: daysAgo(5),
      redemptionsCount: 31,
      revenueAttributed: 14880,
    },
  });

  // Staff & Roster
  const staffAmir = await tx.staffMember.create({
    data: {
      tenantId: tenant.id,
      name: "Amir Khan",
      phone: "+91 98452 10001",
      role: "LINE_COOK",
      maxWeeklyHours: 42,
      hourlyRate: 280,
      availabilityNote: "Prefers evening prep",
    },
  });
  const staffHafiz = await tx.staffMember.create({
    data: {
      tenantId: tenant.id,
      name: "Hafiz Rahman",
      phone: "+91 98452 10002",
      role: "LINE_COOK",
      maxWeeklyHours: 44,
      hourlyRate: 280,
      availabilityNote: "Standby Sat evenings",
    },
  });
  const staffVikram = await tx.staffMember.create({
    data: {
      tenantId: tenant.id,
      name: "Vikram Rao",
      phone: "+91 98452 10003",
      role: "CHEF",
      maxWeeklyHours: 48,
      hourlyRate: 450,
    },
  });
  const staffRiya = await tx.staffMember.create({
    data: {
      tenantId: tenant.id,
      name: "Riya Menon",
      phone: "+91 98452 10004",
      role: "BARISTA",
      maxWeeklyHours: 40,
      hourlyRate: 240,
    },
  });
  const staffSoham = await tx.staffMember.create({
    data: {
      tenantId: tenant.id,
      name: "Soham Das",
      phone: "+91 98452 10005",
      role: "SERVER",
      maxWeeklyHours: 40,
      hourlyRate: 220,
    },
  });

  const monday = getMondayOfCurrentWeek();
  const shiftData: Array<{
    staffMemberId: string;
    dayIndex: number;
    startTime: string;
    endTime: string;
    hours: number;
    roleRequired: "CHEF" | "LINE_COOK" | "SERVER" | "BARISTA" | "CASHIER";
    isPeakWindow: boolean;
    status: "SCHEDULED" | "COVERED";
    coveredByStaffId?: string;
    sickReason?: string;
  }> = [
    { staffMemberId: staffVikram.id, dayIndex: 0, startTime: "09:00", endTime: "17:00", hours: 8, roleRequired: "CHEF", isPeakWindow: false, status: "SCHEDULED" },
    { staffMemberId: staffVikram.id, dayIndex: 2, startTime: "11:00", endTime: "20:00", hours: 9, roleRequired: "CHEF", isPeakWindow: false, status: "SCHEDULED" },
    { staffMemberId: staffVikram.id, dayIndex: 4, startTime: "16:00", endTime: "23:00", hours: 7, roleRequired: "CHEF", isPeakWindow: true, status: "SCHEDULED" },
    { staffMemberId: staffVikram.id, dayIndex: 5, startTime: "16:00", endTime: "23:30", hours: 7.5, roleRequired: "CHEF", isPeakWindow: true, status: "SCHEDULED" },
    { staffMemberId: staffAmir.id, dayIndex: 1, startTime: "11:00", endTime: "19:00", hours: 8, roleRequired: "LINE_COOK", isPeakWindow: false, status: "SCHEDULED" },
    { staffMemberId: staffAmir.id, dayIndex: 4, startTime: "17:00", endTime: "23:00", hours: 6, roleRequired: "LINE_COOK", isPeakWindow: true, status: "SCHEDULED" },
    { staffMemberId: staffAmir.id, dayIndex: 5, startTime: "17:00", endTime: "23:00", hours: 6, roleRequired: "LINE_COOK", isPeakWindow: true, status: "COVERED", coveredByStaffId: staffHafiz.id, sickReason: "Fever reported via WhatsApp" },
    { staffMemberId: staffHafiz.id, dayIndex: 0, startTime: "11:00", endTime: "18:00", hours: 7, roleRequired: "LINE_COOK", isPeakWindow: false, status: "SCHEDULED" },
    { staffMemberId: staffHafiz.id, dayIndex: 3, startTime: "16:00", endTime: "22:30", hours: 6.5, roleRequired: "LINE_COOK", isPeakWindow: false, status: "SCHEDULED" },
    { staffMemberId: staffRiya.id, dayIndex: 0, startTime: "08:00", endTime: "15:00", hours: 7, roleRequired: "BARISTA", isPeakWindow: false, status: "SCHEDULED" },
    { staffMemberId: staffRiya.id, dayIndex: 2, startTime: "08:00", endTime: "15:00", hours: 7, roleRequired: "BARISTA", isPeakWindow: false, status: "SCHEDULED" },
    { staffMemberId: staffRiya.id, dayIndex: 5, startTime: "09:00", endTime: "17:00", hours: 8, roleRequired: "BARISTA", isPeakWindow: true, status: "SCHEDULED" },
    { staffMemberId: staffRiya.id, dayIndex: 6, startTime: "09:00", endTime: "17:00", hours: 8, roleRequired: "BARISTA", isPeakWindow: true, status: "SCHEDULED" },
    { staffMemberId: staffSoham.id, dayIndex: 4, startTime: "17:00", endTime: "23:00", hours: 6, roleRequired: "SERVER", isPeakWindow: true, status: "SCHEDULED" },
    { staffMemberId: staffSoham.id, dayIndex: 5, startTime: "17:00", endTime: "23:00", hours: 6, roleRequired: "SERVER", isPeakWindow: true, status: "SCHEDULED" },
    { staffMemberId: staffSoham.id, dayIndex: 6, startTime: "12:00", endTime: "20:00", hours: 8, roleRequired: "SERVER", isPeakWindow: true, status: "SCHEDULED" },
  ];

  for (const s of shiftData) {
    const shiftDate = new Date(monday);
    shiftDate.setDate(monday.getDate() + s.dayIndex);
    const createdShift = await tx.shift.create({
      data: {
        tenantId: tenant.id,
        staffMemberId: s.staffMemberId,
        dayIndex: s.dayIndex,
        shiftDate,
        startTime: s.startTime,
        endTime: s.endTime,
        hours: s.hours,
        roleRequired: s.roleRequired,
        isPeakWindow: s.isPeakWindow,
        status: s.status,
        coveredByStaffId: s.coveredByStaffId,
        sickReason: s.sickReason,
      },
    });
    if (s.status === "COVERED" && s.coveredByStaffId) {
      await tx.shiftCoverRequest.create({
        data: {
          tenantId: tenant.id,
          shiftId: createdShift.id,
          candidateStaffId: s.coveredByStaffId,
          status: "ACCEPTED",
          respondedAt: hoursFromNow(-3),
          messageText: "Amir is sick for Sat 17:00–23:00. Reply ACCEPT to cover this peak shift.",
        },
      });
    }
  }

  // Morning Brief Snapshot & Action Items ("Needs You")
  await tx.dailyBriefSnapshot.create({
    data: {
      tenantId: tenant.id,
      briefDate: new Date(),
      greeting: `Good morning, ${(owner?.name ?? BREW_OWNER_SPEC.name).split(" ")[0]}`,
      coversBooked: 94,
      usualCovers: 88,
      totalOrders: 46,
      totalSales: 28450,
      channelSplitJson: { SWIGGY: 12100, ZOMATO: 9850, DIRECT_WEB: 6500 },
      moduleHealthJson: {
        reservations: { status: "Active", detail: "14 bookings confirmed" },
        orders: { status: "Active", detail: "3 live tickets in queue" },
        noShow: { status: "Active", detail: "2h auto-pings enabled" },
        reviews: { status: "Active", detail: "4.8 ★ avg · 1 private ticket" },
        promos: { status: "Attention", detail: "Tue lunch -38% dip draft" },
        inventory: { status: "Attention", detail: "2 low items · PO-108 ready" },
        roster: { status: "Active", detail: "Sat peak covered by Hafiz" },
      },
    },
  });

  await tx.actionItem.createMany({
    data: [
      {
        tenantId: tenant.id,
        category: "PURCHASE_ORDER",
        title: "Approve Supplier PO-108 · Sahyadri Poultry & Dairy",
        subtitle: "Chicken Thigh (16%) & Coconut Milk (22%) below 25% threshold · Est. ₹8,680",
        urgency: "HIGH",
        status: "PENDING",
        targetEntityType: "PurchaseOrder",
        targetEntityId: draftPo.id,
        payloadJson: { poNumber: "PO-108", estimatedCost: 8680 },
      },
      {
        tenantId: tenant.id,
        category: "NEGATIVE_REVIEW",
        title: "Private 3★ Feedback · Vikramaditya Sen",
        subtitle: "\"Food ok, waited 40 min for mains during peak rush.\" — Held privately before Google routing",
        urgency: "HIGH",
        status: "PENDING",
        targetEntityType: "ReviewFeedback",
        targetEntityId: negReview.id,
        payloadJson: { rating: 3, guestName: "Vikramaditya Sen" },
      },
      {
        tenantId: tenant.id,
        category: "PROMO_APPROVAL",
        title: "Approve Tue Lunch Dip Promo (214 Regulars)",
        subtitle: "38% covers dip detected · Offer: Curry & Coffee Combo at ₹499 before 11 AM",
        urgency: "MEDIUM",
        status: "PENDING",
        targetEntityType: "PromoCampaign",
        targetEntityId: draftPromo.id,
        payloadJson: { recipientCount: 214, dipPct: 38 },
      },
    ],
  });

  await tx.jobRunLog.create({
    data: {
      tenantId: tenant.id,
      jobName: "morning-brief-generator",
      status: "SUCCESS",
      summary: "Generated 7:00 AM Morning Brief with 3 pending owner approvals.",
      itemsProcessed: 7,
    },
  });

  return tenant;
}

export async function seedBistroRasa(
  tx: SeedDbClient,
  passwordHash: string,
  slugOverride = "bistro-rasa",
) {
  const tenant = await tx.tenant.create({
    data: {
      name: "Bistro Rasa",
      slug: slugOverride,
      venueType: "BISTRO",
      currency: "USD",
      currencySymbol: "$",
      timezone: "Asia/Singapore",
      address: "18 Keong Saik Rd, Singapore 089125",
      mapsUrl: "https://maps.google.com/?q=18+Keong+Saik+Rd+Singapore",
      googleReviewUrl: "https://g.page/r/bistro-rasa-sg/review",
      settings: {
        create: RASA_SETTINGS,
      },
    },
  });

  const owner = await ensureDemoUser(tx, tenant.id, passwordHash, RASA_OWNER_SPEC);

  for (const u of RASA_EXTRA_USERS) {
    await ensureDemoUser(tx, tenant.id, passwordHash, u);
  }

  const tableSpecs = [
    { code: "T1", zone: "WINDOW", capacity: 2, posX: 0, posY: 0, status: "AVAILABLE" },
    { code: "T2", zone: "WINDOW", capacity: 2, posX: 1, posY: 0, status: "CONFIRMED" },
    { code: "T3", zone: "INDOOR", capacity: 4, posX: 2, posY: 0, status: "SEATED" },
    { code: "T4", zone: "INDOOR", capacity: 4, posX: 0, posY: 1, status: "CONFIRMED" },
    { code: "T5", zone: "INDOOR", capacity: 4, posX: 1, posY: 1, status: "AVAILABLE" },
    { code: "T6", zone: "INDOOR", capacity: 6, posX: 2, posY: 1, status: "AVAILABLE" },
    { code: "T7", zone: "PATIO", capacity: 2, posX: 0, posY: 2, status: "CONFIRMED" },
    { code: "T8", zone: "PATIO", capacity: 4, posX: 1, posY: 2, status: "HELD" },
    { code: "T9", zone: "PATIO", capacity: 6, posX: 2, posY: 2, status: "CONFIRMED" },
    { code: "T10", zone: "INDOOR", capacity: 8, posX: 3, posY: 1, status: "AVAILABLE" },
  ] as const;

  const tables = [];
  for (const t of tableSpecs) {
    tables.push(await tx.floorTable.create({ data: { tenantId: tenant.id, ...t } }));
  }

  const custMei = await tx.customer.create({
    data: {
      tenantId: tenant.id,
      name: "Mei Ling",
      phone: "+65 9123 4501",
      segment: "VIP",
      visitCount: 8,
      orderCount: 11,
      totalSpend: 920,
      lastVisitAt: daysAgo(2),
      favoriteItem: "Nyonya Laksa Lemak",
    },
  });

  await tx.reservation.createMany({
    data: [
      {
        tenantId: tenant.id,
        customerId: custMei.id,
        floorTableId: tables[3].id, // T4
        guestName: "Mei Ling",
        guestPhone: "+65 9123 4501",
        partySize: 4,
        reservationAt: hoursFromNow(1.5),
        status: "CONFIRMED",
        source: "WHATSAPP_AI",
        confirmedAt: hoursFromNow(-1),
      },
      {
        tenantId: tenant.id,
        floorTableId: tables[8].id, // T9 (6 pax)
        guestName: "Marcus Lim",
        guestPhone: "+65 9123 8899",
        partySize: 6,
        reservationAt: hoursFromNow(2),
        status: "WAITING_CONFIRM",
        source: "WHATSAPP_AI",
        pingSentAt: hoursFromNow(-0.9),
      },
    ],
  });

  await tx.waitlistEntry.create({
    data: {
      tenantId: tenant.id,
      guestName: "Elena Wong",
      guestPhone: "+65 9234 7788",
      partySize: 6,
      desiredTime: hoursFromNow(2),
      status: "WAITING",
      notes: "Patio T9 preferred if available",
    },
  });

  const supAhSeng = await tx.supplier.create({
    data: {
      tenantId: tenant.id,
      name: "Ah Seng Trading",
      contactName: "Ah Seng",
      phone: "+65 6222 8899",
      email: "orders@ahsengtrading.sg",
      leadTimeDays: 1,
    },
  });

  const ingChicken = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supAhSeng.id,
      name: "Chicken Thigh",
      unit: "kg",
      currentStock: 3.6,
      parLevel: 24.0, // 15%
      reorderThresholdPct: 25,
      packSize: 5,
      unitCost: 8.5,
    },
  });
  const ingCoconut = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supAhSeng.id,
      name: "Fresh Coconut Milk",
      unit: "L",
      currentStock: 3.0,
      parLevel: 15.0, // 20%
      reorderThresholdPct: 25,
      packSize: 4,
      unitCost: 4.2,
    },
  });
  const ingJasmine = await tx.ingredient.create({
    data: {
      tenantId: tenant.id,
      supplierId: supAhSeng.id,
      name: "Jasmine Rice",
      unit: "kg",
      currentStock: 26.0,
      parLevel: 30.0, // 87%
      reorderThresholdPct: 25,
      packSize: 10,
      unitCost: 2.8,
    },
  });

  const menuLaksa = await tx.menuItem.create({
    data: {
      tenantId: tenant.id,
      name: "Nyonya Laksa Lemak",
      category: "Mains",
      price: 18,
      description: "Rich coconut laksa broth, poached chicken thigh, prawns & rice noodles.",
      modifiersJson: ["Extra Chili", "No Cockles"],
    },
  });
  const menuChickenRice = await tx.menuItem.create({
    data: {
      tenantId: tenant.id,
      name: "Heritage Chicken Rice",
      category: "Mains",
      price: 15,
      description: "Silky poached chicken thigh, fragrant jasmine rice & ginger-scallion oil.",
      modifiersJson: ["Extra Chicken (+$4)", "Dark Soy"],
    },
  });

  await tx.recipeBomItem.createMany({
    data: [
      { tenantId: tenant.id, menuItemId: menuLaksa.id, ingredientId: ingChicken.id, quantityPerUnit: 0.18 },
      { tenantId: tenant.id, menuItemId: menuLaksa.id, ingredientId: ingCoconut.id, quantityPerUnit: 0.2 },
      { tenantId: tenant.id, menuItemId: menuChickenRice.id, ingredientId: ingChicken.id, quantityPerUnit: 0.24 },
      { tenantId: tenant.id, menuItemId: menuChickenRice.id, ingredientId: ingJasmine.id, quantityPerUnit: 0.2 },
    ],
  });

  const poRasa = await tx.purchaseOrder.create({
    data: {
      tenantId: tenant.id,
      supplierId: supAhSeng.id,
      poNumber: "PO-204",
      status: "DRAFT",
      totalEstimatedCost: 220.4,
      notes: "Auto-drafted by Recipe BOM watch.",
      items: {
        create: [
          { tenantId: tenant.id, ingredientId: ingChicken.id, quantity: 20, unit: "kg", estimatedCost: 170 },
          { tenantId: tenant.id, ingredientId: ingCoconut.id, quantity: 12, unit: "L", estimatedCost: 50.4 },
        ],
      },
    },
  });

  await tx.order.create({
    data: {
      tenantId: tenant.id,
      orderNumber: "#2081",
      channel: "GRABFOOD",
      customerName: "Daniel Koh",
      customerPhone: "+65 9876 5432",
      deliveryAddress: "12 Tiong Bahru Rd #04-11",
      fulfillmentType: "DELIVERY",
      status: "NEW",
      subtotal: 36,
      total: 36,
      pickupEta: hoursFromNow(0.3),
      items: {
        create: [
          { tenantId: tenant.id, menuItemId: menuLaksa.id, itemName: "Nyonya Laksa Lemak", quantity: 2, unitPrice: 18, modifiers: "Extra Chili" },
        ],
      },
    },
  });

  await tx.order.create({
    data: {
      tenantId: tenant.id,
      orderNumber: "#2082",
      channel: "DIRECT_WEB",
      customerName: "Mei Ling",
      customerPhone: "+65 9123 4501",
      fulfillmentType: "PICKUP",
      status: "PREPARING",
      subtotal: 30,
      total: 30,
      pickupEta: hoursFromNow(0.2),
      bomDeducted: true,
      items: {
        create: [
          { tenantId: tenant.id, menuItemId: menuChickenRice.id, itemName: "Heritage Chicken Rice", quantity: 2, unitPrice: 15 },
        ],
      },
    },
  });

  await tx.reviewFeedback.createMany({
    data: [
      {
        tenantId: tenant.id,
        customerId: custMei.id,
        guestName: "Mei Ling",
        guestPhone: "+65 9123 4501",
        rating: 5,
        comment: "Best Nyonya Laksa on Keong Saik!",
        sentiment: "POSITIVE",
        routeStatus: "ROUTED_TO_GOOGLE",
        checkInSentAt: daysAgo(1),
        repliedAt: daysAgo(1),
      },
      {
        tenantId: tenant.id,
        guestName: "Jason Tan",
        guestPhone: "+65 9333 1122",
        rating: 2,
        comment: "Broth arrived lukewarm on Foodpanda order.",
        sentiment: "NEGATIVE",
        routeStatus: "PRIVATE_ESCALATION",
        checkInSentAt: daysAgo(1),
      },
    ],
  });

  const coverRows = [
    { dayIndex: 0, dayLabel: "Mon", daypart: "LUNCH", usualCovers: 42, bookedCovers: 40, projectedCovers: 41, dipPct: 2, isDipFlagged: false },
    { dayIndex: 1, dayLabel: "Tue", daypart: "LUNCH", usualCovers: 46, bookedCovers: 22, projectedCovers: 29, dipPct: 37, isDipFlagged: true },
    { dayIndex: 2, dayLabel: "Wed", daypart: "LUNCH", usualCovers: 48, bookedCovers: 45, projectedCovers: 47, dipPct: 2, isDipFlagged: false },
    { dayIndex: 3, dayLabel: "Thu", daypart: "DINNER", usualCovers: 72, bookedCovers: 69, projectedCovers: 71, dipPct: 1, isDipFlagged: false },
    { dayIndex: 4, dayLabel: "Fri", daypart: "DINNER", usualCovers: 98, bookedCovers: 96, projectedCovers: 102, dipPct: 0, isDipFlagged: false },
    { dayIndex: 5, dayLabel: "Sat", daypart: "DINNER", usualCovers: 108, bookedCovers: 104, projectedCovers: 110, dipPct: 0, isDipFlagged: false },
    { dayIndex: 6, dayLabel: "Sun", daypart: "LUNCH", usualCovers: 74, bookedCovers: 70, projectedCovers: 72, dipPct: 3, isDipFlagged: false },
  ] as const;

  await tx.historicalCoverStat.createMany({
    data: coverRows.map((c) => ({ tenantId: tenant.id, ...c })),
  });

  const staff1 = await tx.staffMember.create({
    data: { tenantId: tenant.id, name: "Chef Wei Lin", phone: "+65 9001 1001", role: "CHEF", maxWeeklyHours: 48, hourlyRate: 35 },
  });
  const staff2 = await tx.staffMember.create({
    data: { tenantId: tenant.id, name: "Chloe Ng", phone: "+65 9001 1002", role: "SERVER", maxWeeklyHours: 40, hourlyRate: 18 },
  });

  const monday = getMondayOfCurrentWeek();
  await tx.shift.createMany({
    data: [
      { tenantId: tenant.id, staffMemberId: staff1.id, dayIndex: 4, shiftDate: monday, startTime: "17:00", endTime: "23:00", hours: 6, roleRequired: "CHEF", isPeakWindow: true, status: "SCHEDULED" },
      { tenantId: tenant.id, staffMemberId: staff2.id, dayIndex: 5, shiftDate: monday, startTime: "17:00", endTime: "23:00", hours: 6, roleRequired: "SERVER", isPeakWindow: true, status: "SCHEDULED" },
    ],
  });

  await tx.dailyBriefSnapshot.create({
    data: {
      tenantId: tenant.id,
      briefDate: new Date(),
      greeting: `Good morning, ${owner?.name ?? RASA_OWNER_SPEC.name}`,
      coversBooked: 68,
      usualCovers: 64,
      totalOrders: 34,
      totalSales: 1420,
      channelSplitJson: { GRABFOOD: 640, FOODPANDA: 430, DIRECT_WEB: 350 },
      moduleHealthJson: {
        reservations: { status: "Active", detail: "9 bookings confirmed" },
        orders: { status: "Active", detail: "2 live tickets in queue" },
        noShow: { status: "Active", detail: "T9 ping pending" },
        reviews: { status: "Active", detail: "4.7 ★ avg" },
        promos: { status: "Attention", detail: "Tue lunch -37% dip" },
        inventory: { status: "Attention", detail: "PO-204 Ah Seng Trading" },
        roster: { status: "Active", detail: "Weekend peak staffed" },
      },
    },
  });

  await tx.actionItem.create({
    data: {
      tenantId: tenant.id,
      category: "PURCHASE_ORDER",
      title: "Approve Supplier PO-204 · Ah Seng Trading",
      subtitle: "Chicken Thigh (15%) & Fresh Coconut Milk (20%) below threshold · Est. $220.40",
      urgency: "HIGH",
      status: "PENDING",
      targetEntityType: "PurchaseOrder",
      targetEntityId: poRasa.id,
      payloadJson: { poNumber: "PO-204", estimatedCost: 220.4 },
    },
  });

  return tenant;
}

export async function runSeed(
  client: PrismaClient = prisma,
  options?: {
    brewSlug?: string;
    rasaSlug?: string;
    afterBrewSeeded?: (tx: Prisma.TransactionClient, tenantId: string) => Promise<void>;
  },
) {
  console.log("Running non-destructive idempotent database seed...");

  const brewSlug = options?.brewSlug ?? "brew-and-crumb";
  const rasaSlug = options?.rasaSlug ?? "bistro-rasa";
  const passwordHash = await bcrypt.hash("demo1234", 10);

  const existingBrew = await client.tenant.findUnique({
    where: { slug: brewSlug },
  });
  const brew = existingBrew
    ? (await preserveExistingTenant(client, existingBrew.id, BREW_SETTINGS), existingBrew)
    : await client.$transaction(
        async (tx) => {
          const seeded = await seedBrewAndCrumb(tx, passwordHash, brewSlug);
          if (options?.afterBrewSeeded) {
            await options.afterBrewSeeded(tx, seeded.id);
          }
          return seeded;
        },
        { maxWait: 10000, timeout: 60000 },
      );

  const existingRasa = await client.tenant.findUnique({
    where: { slug: rasaSlug },
  });
  const rasa = existingRasa
    ? (await preserveExistingTenant(client, existingRasa.id, RASA_SETTINGS), existingRasa)
    : await client.$transaction(
        (tx) => seedBistroRasa(tx, passwordHash, rasaSlug),
        { maxWait: 10000, timeout: 60000 },
      );

  console.log(
    `Seed complete — Brew & Crumb (${brew.slug}): ${existingBrew ? "reused existing tenant" : "created"}, Bistro Rasa (${rasa.slug}): ${existingRasa ? "reused existing tenant" : "created"}`,
  );

  return { brew, rasa, reusedBrew: Boolean(existingBrew), reusedRasa: Boolean(existingRasa) };
}

const entryArg = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href.toLowerCase() : "";
const isDirectExecution = !process.env.VITEST && Boolean(entryArg) && import.meta.url.toLowerCase() === entryArg;

if (isDirectExecution) {
  runSeed()
    .catch((err) => {
      console.error("Seed error:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
