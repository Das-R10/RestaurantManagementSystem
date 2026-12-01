import { PrismaClient, type UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_MANAGER_PERMISSIONS } from "../src/lib/rbac";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("demo1234", 10);

  const tenants = await prisma.tenant.findMany({
    include: { settings: true },
  });

  for (const tenant of tenants) {
    if (tenant.settings && !tenant.settings.managerPermissionsJson) {
      await prisma.tenantSettings.update({
        where: { id: tenant.settings.id },
        data: { managerPermissionsJson: DEFAULT_MANAGER_PERMISSIONS as object },
      });
    }
  }

  const existingUsers = await prisma.user.findMany({
    include: { profile: true, memberships: true },
  });

  const codeByEmail: Record<string, string> = {
    "aarav@brewandcrumb.in": "EMP-BC-O1",
    "admin@tableops.ai": "EMP-SA-01",
    "meera@brewandcrumb.in": "EMP-BC-M1",
    "kitchen@brewandcrumb.in": "EMP-BC-K1",
    "wei@bistrorasa.sg": "EMP-BR-O1",
    "nadia@bistrorasa.sg": "EMP-BR-M1",
  };

  for (let i = 0; i < existingUsers.length; i++) {
    const user = existingUsers[i]!;
    const code = user.employeeCode ?? codeByEmail[user.email] ?? `EMP-${String(i + 1).padStart(3, "0")}`;

    if (!user.employeeCode) {
      await prisma.user.update({
        where: { id: user.id },
        data: { employeeCode: code },
      });
    }

    if (!user.profile) {
      await prisma.employeeProfile.create({
        data: {
          tenantId: user.tenantId,
          userId: user.id,
          maxDiscountPct: user.role === "OWNER" || user.role === "SUPER_ADMIN" ? 50 : user.role === "MANAGER" ? 25 : 0,
          canMergeTables: user.role !== "KITCHEN_STAFF" && user.role !== "HOST",
          canProcessRefunds: user.role === "OWNER" || user.role === "SUPER_ADMIN",
          canReopenKds: user.role === "OWNER" || user.role === "SUPER_ADMIN" || user.role === "MANAGER" || user.role === "KITCHEN_STAFF",
        },
      });
    }

    if (user.memberships.length === 0) {
      await prisma.tenantMembership.create({
        data: {
          userId: user.id,
          tenantId: user.tenantId,
          role: user.role,
          isDefault: true,
          isActive: true,
        },
      });
    }
  }

  const brew = await prisma.tenant.findUnique({ where: { slug: "brew-and-crumb" } });
  const rasa = await prisma.tenant.findUnique({ where: { slug: "bistro-rasa" } });

  const newAccounts: Array<{
    tenantId: string;
    email: string;
    name: string;
    role: UserRole;
    employeeCode: string;
    section: string;
  }> = [];

  if (brew) {
    newAccounts.push(
      {
        tenantId: brew.id,
        email: "waiter@brewandcrumb.in",
        name: "Rohan Das",
        role: "WAITER",
        employeeCode: "EMP-BC-W1",
        section: "INDOOR",
      },
      {
        tenantId: brew.id,
        email: "host@brewandcrumb.in",
        name: "Priya Menon",
        role: "HOST",
        employeeCode: "EMP-BC-H1",
        section: "RECEPTION",
      },
    );
  }

  if (rasa) {
    newAccounts.push(
      {
        tenantId: rasa.id,
        email: "waiter@bistrorasa.sg",
        name: "Kevin Lim",
        role: "WAITER",
        employeeCode: "EMP-BR-W1",
        section: "INDOOR",
      },
      {
        tenantId: rasa.id,
        email: "host@bistrorasa.sg",
        name: "Siti Rahman",
        role: "HOST",
        employeeCode: "EMP-BR-H1",
        section: "RECEPTION",
      },
    );
  }

  for (const acc of newAccounts) {
    const exists = await prisma.user.findUnique({ where: { email: acc.email } });
    if (!exists) {
      await prisma.user.create({
        data: {
          tenantId: acc.tenantId,
          email: acc.email,
          name: acc.name,
          employeeCode: acc.employeeCode,
          passwordHash,
          role: acc.role,
          isActive: true,
          profile: {
            create: {
              tenantId: acc.tenantId,
              section: acc.section,
              maxDiscountPct: acc.role === "WAITER" ? 5 : 0,
              canMergeTables: acc.role === "WAITER",
            },
          },
          memberships: {
            create: {
              tenantId: acc.tenantId,
              role: acc.role,
              isDefault: true,
              isActive: true,
            },
          },
        },
      });
    }
  }

  console.log("Milestone A non-destructive backfill complete.");
}

main()
  .catch((err) => {
    console.error("Backfill error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
