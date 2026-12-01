import { prisma } from "@/lib/db";
import type { MessageSenderType, Prisma } from "@prisma/client";

export interface DispatchWhatsAppInput {
  tenantId: string;
  customerPhone: string;
  customerName?: string;
  body: string;
  senderType: MessageSenderType;
  toolUsed?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Provider-agnostic WhatsApp Cloud API dispatcher.
 * Sends to Meta Graph API when live credentials are configured; otherwise persists
 * seamlessly in Interactive Sandbox Mode for live customer demos.
 */
export async function dispatchWhatsAppMessage(input: DispatchWhatsAppInput) {
  const settings = await prisma.tenantSettings.findUnique({
    where: { tenantId: input.tenantId },
  });

  const phone = input.customerPhone.trim();
  const thread = await prisma.conversationThread.upsert({
    where: {
      tenantId_customerPhone: {
        tenantId: input.tenantId,
        customerPhone: phone,
      },
    },
    update: {
      lastMessageAt: new Date(),
      ...(input.customerName ? { customerName: input.customerName } : {}),
    },
    create: {
      tenantId: input.tenantId,
      customerPhone: phone,
      customerName: input.customerName ?? phone,
      autopilotEnabled: settings?.autopilotEnabled ?? true,
      lastMessageAt: new Date(),
    },
  });

  let deliveryMode: "SANDBOX" | "CLOUD_API" = "SANDBOX";
  let externalMessageId: string | undefined;

  if (
    settings?.whatsappMode === "CLOUD_API" &&
    settings.whatsappPhoneNumberId &&
    process.env.WHATSAPP_CLOUD_API_TOKEN
  ) {
    try {
      const response = await fetch(
        `https://graph.facebook.com/v20.0/${settings.whatsappPhoneNumberId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_API_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: phone.replace(/[^0-9]/g, ""),
            type: "text",
            text: { body: input.body },
          }),
        },
      );
      if (response.ok) {
        const json = (await response.json()) as { messages?: Array<{ id: string }> };
        deliveryMode = "CLOUD_API";
        externalMessageId = json.messages?.[0]?.id;
      }
    } catch {
      // Fallback safely to Sandbox persistence if external API is unreachable
      deliveryMode = "SANDBOX";
    }
  }

  const message = await prisma.conversationMessage.create({
    data: {
      tenantId: input.tenantId,
      threadId: thread.id,
      direction: "OUTBOUND",
      senderType: input.senderType,
      body: input.body,
      toolUsed: input.toolUsed,
      metadataJson: {
        deliveryMode,
        externalMessageId,
        ...(input.metadata ?? {}),
      } as Prisma.InputJsonValue,
    },
  });

  return { thread, message, deliveryMode };
}

export async function recordInboundWhatsAppMessage(input: {
  tenantId: string;
  customerPhone: string;
  customerName?: string;
  body: string;
}) {
  const phone = input.customerPhone.trim();
  const thread = await prisma.conversationThread.upsert({
    where: {
      tenantId_customerPhone: {
        tenantId: input.tenantId,
        customerPhone: phone,
      },
    },
    update: {
      lastMessageAt: new Date(),
      ...(input.customerName ? { customerName: input.customerName } : {}),
    },
    create: {
      tenantId: input.tenantId,
      customerPhone: phone,
      customerName: input.customerName ?? phone,
      autopilotEnabled: true,
      lastMessageAt: new Date(),
    },
  });

  const message = await prisma.conversationMessage.create({
    data: {
      tenantId: input.tenantId,
      threadId: thread.id,
      direction: "INBOUND",
      senderType: "GUEST",
      body: input.body,
    },
  });

  return { thread, message };
}
