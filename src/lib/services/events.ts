import type { Prisma, PrismaClient } from "@prisma/client";

export type OutboxTopic =
  | "order.created"
  | "order.updated"
  | "order.cancelled"
  | "kitchen.ticket.created"
  | "kitchen.item.updated"
  | "kitchen.order.ready"
  | "table.updated"
  | "table.assigned"
  | "table.cleaned"
  | "waiter.alert"
  | "host.walkin.seated"
  | "bill.settled"
  | "bill.refunded"
  | "qr.order.pending";

type DbClient = Prisma.TransactionClient | PrismaClient;

export async function publishOutboxEvent(
  db: DbClient,
  input: {
    tenantId: string;
    topic: OutboxTopic;
    aggregateType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
  },
) {
  return db.outboxEvent.create({
    data: {
      tenantId: input.tenantId,
      topic: input.topic,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      payloadJson: input.payload as Prisma.InputJsonValue,
      status: "PENDING",
    },
  });
}
