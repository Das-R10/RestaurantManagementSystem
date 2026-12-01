import type { Prisma, PrismaClient, TicketPriority } from "@prisma/client";
import { publishOutboxEvent } from "@/lib/services/events";

type DbClient = Prisma.TransactionClient | PrismaClient;

const DEFAULT_STATIONS = [
  { code: "MAIN_KITCHEN", name: "Main Kitchen", sortOrder: 1, printerName: "Kitchen-Thermal-01" },
  { code: "BEVERAGE", name: "Beverage / Barista", sortOrder: 2, printerName: "Bar-Thermal-02" },
  { code: "DESSERT", name: "Dessert", sortOrder: 3, printerName: "Pastry-Thermal-03" },
  { code: "GRILL", name: "Grill", sortOrder: 4, printerName: "Grill-Thermal-04" },
  { code: "BAKERY", name: "Bakery", sortOrder: 5, printerName: "Bakery-Thermal-05" },
];

export async function ensureDefaultKitchenStations(db: DbClient, tenantId: string) {
  let stations = await db.kitchenStation.findMany({
    where: { tenantId, isActive: true },
    orderBy: { sortOrder: "asc" },
  });

  if (stations.length === 0) {
    await db.kitchenStation.createMany({
      data: DEFAULT_STATIONS.map((s) => ({
        tenantId,
        code: s.code,
        name: s.name,
        sortOrder: s.sortOrder,
        printerName: s.printerName,
        isActive: true,
      })),
      skipDuplicates: true,
    });

    stations = await db.kitchenStation.findMany({
      where: { tenantId, isActive: true },
      orderBy: { sortOrder: "asc" },
    });
  }

  return stations;
}

function inferStationCodeFromNameOrCategory(itemName: string, category?: string): string {
  const hay = `${itemName} ${category ?? ""}`.toLowerCase();
  if (/coffee|latte|tea|chai|juice|shake|mojito|soda|espresso|drink|beverage|cooler/.test(hay)) {
    return "BEVERAGE";
  }
  if (/brownie|cake|tiramisu|gelato|ice cream|panna cotta|dessert|pudding|waffle/.test(hay)) {
    return "DESSERT";
  }
  if (/croissant|bread|brioche|naan|roti|bakery|tart|muffin|pastry|garlic bread/.test(hay)) {
    return "BAKERY";
  }
  if (/grill|tikka|kebab|steak|skewer|burger|roast|satay|wings/.test(hay)) {
    return "GRILL";
  }
  return "MAIN_KITCHEN";
}

export async function createKitchenTicketsForOrderItems(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    orderId: string;
    orderNumber: string;
    priority?: TicketPriority;
    items: Array<{
      id: string;
      menuItemId: string | null;
      itemName: string;
      quantity: number;
      modifiers: string | null;
      notes: string | null;
    }>;
  },
) {
  if (input.items.length === 0) return [];

  const stations = await ensureDefaultKitchenStations(tx, input.tenantId);
  const stationByCode = new Map(stations.map((s) => [s.code, s]));
  const fallbackStation = stationByCode.get("MAIN_KITCHEN") ?? stations[0];
  if (!fallbackStation) return [];

  const menuIds = input.items.map((i) => i.menuItemId).filter((id): id is string => Boolean(id));
  const [menuLinks, menuItems] = await Promise.all([
    menuIds.length > 0
      ? tx.menuItemStation.findMany({
          where: { tenantId: input.tenantId, menuItemId: { in: menuIds } },
          include: { kitchenStation: true },
        })
      : Promise.resolve([]),
    menuIds.length > 0
      ? tx.menuItem.findMany({
          where: { tenantId: input.tenantId, id: { in: menuIds } },
          select: { id: true, category: true },
        })
      : Promise.resolve([]),
  ]);

  const categoryByMenuId = new Map(menuItems.map((m) => [m.id, m.category]));
  const linksByMenuId = new Map<string, string[]>();
  for (const link of menuLinks) {
    if (!link.kitchenStation.isActive) continue;
    const arr = linksByMenuId.get(link.menuItemId) ?? [];
    arr.push(link.kitchenStationId);
    linksByMenuId.set(link.menuItemId, arr);
  }

  // Group items by stationId
  const itemsByStation = new Map<string, typeof input.items>();
  for (const item of input.items) {
    const mappedIds = item.menuItemId ? linksByMenuId.get(item.menuItemId) : undefined;
    const targetStationIds =
      mappedIds && mappedIds.length > 0
        ? mappedIds
        : [
            (
              stationByCode.get(
                inferStationCodeFromNameOrCategory(
                  item.itemName,
                  item.menuItemId ? categoryByMenuId.get(item.menuItemId) : undefined,
                ),
              ) ?? fallbackStation
            ).id,
          ];

    for (const stationId of targetStationIds) {
      const bucket = itemsByStation.get(stationId) ?? [];
      bucket.push(item);
      itemsByStation.set(stationId, bucket);
    }
  }

  const createdTickets = [];
  for (const [stationId, stationItems] of itemsByStation.entries()) {
    const st = stations.find((s) => s.id === stationId) ?? fallbackStation;
    const ticket = await tx.kitchenTicket.create({
      data: {
        tenantId: input.tenantId,
        orderId: input.orderId,
        kitchenStationId: st.id,
        ticketNumber: `${input.orderNumber}-${st.code.slice(0, 3)}`,
        priority: input.priority ?? "NORMAL",
        status: "PENDING",
        items: {
          create: stationItems.map((si) => ({
            tenantId: input.tenantId,
            orderItemId: si.id,
            itemName: si.itemName,
            quantity: si.quantity,
            modifiers: si.modifiers,
            notes: si.notes,
            status: "PENDING",
          })),
        },
      },
      include: { items: true, kitchenStation: true },
    });
    createdTickets.push(ticket);
  }

  await publishOutboxEvent(tx, {
    tenantId: input.tenantId,
    topic: "kitchen.ticket.created",
    aggregateType: "Order",
    aggregateId: input.orderId,
    payload: {
      orderId: input.orderId,
      orderNumber: input.orderNumber,
      ticketCount: createdTickets.length,
    },
  });

  return createdTickets;
}
