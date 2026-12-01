import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireApiAuth } from "@/lib/tenant";

export const maxDuration = 60;

const STREAM_POLL_MS = 2500;
const STREAM_KEEPALIVE_MS = 15000;
const STREAM_MAX_LIFETIME_MS = 50000;

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const { tenantId } = auth.ctx;
  const encoder = new TextEncoder();

  const afterParam = req.nextUrl.searchParams.get("after");
  const parsedAfter = afterParam ? new Date(afterParam) : null;
  const initialCursor =
    parsedAfter && !Number.isNaN(parsedAfter.getTime())
      ? parsedAfter
      : new Date(Date.now() - 2000);

  const stream = new ReadableStream({
    async start(controller) {
      let lastSeenAt = initialCursor;
      let closed = false;

      const sendChunk = (event: string, data: unknown, id?: string) => {
        if (closed) return;
        const lines: string[] = [];
        if (id) lines.push(`id: ${id}`);
        lines.push(`event: ${event}`);
        lines.push(`data: ${JSON.stringify(data)}`);
        lines.push("");
        controller.enqueue(encoder.encode(lines.join("\n") + "\n"));
      };

      sendChunk("connected", { tenantId, ts: new Date().toISOString() });

      const pollInterval = setInterval(async () => {
        if (closed) return;
        try {
          const events = await prisma.outboxEvent.findMany({
            where: {
              tenantId,
              createdAt: { gt: lastSeenAt },
            },
            orderBy: { createdAt: "asc" },
            take: 25,
          });

          if (events.length > 0) {
            const idsToMark: string[] = [];
            for (const ev of events) {
              sendChunk(
                ev.topic,
                {
                  id: ev.id,
                  topic: ev.topic,
                  aggregateType: ev.aggregateType,
                  aggregateId: ev.aggregateId,
                  payload: ev.payloadJson,
                  createdAt: ev.createdAt.toISOString(),
                },
                ev.id,
              );
              lastSeenAt = ev.createdAt;
              if (ev.status === "PENDING") {
                idsToMark.push(ev.id);
              }
            }

            if (idsToMark.length > 0) {
              await prisma.outboxEvent.updateMany({
                where: { id: { in: idsToMark }, tenantId },
                data: { status: "PUBLISHED", publishedAt: new Date(), attempts: { increment: 1 } },
              });
            }
          }
        } catch {
          // Keep SSE connection resilient across transient reads
        }
      }, STREAM_POLL_MS);

      const pingInterval = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
        } catch {
          closed = true;
        }
      }, STREAM_KEEPALIVE_MS);

      const closeStream = () => {
        if (closed) return;
        closed = true;
        clearInterval(pollInterval);
        clearInterval(pingInterval);
        clearTimeout(rolloverTimer);
        try {
          controller.close();
        } catch {
          // Ignore already closed stream
        }
      };

      // Gracefully recycle SSE stream before Vercel serverless maxDuration so EventSource auto-reconnects cleanly
      const rolloverTimer = setTimeout(() => {
        sendChunk("reconnect", { cursor: lastSeenAt.toISOString() });
        closeStream();
      }, STREAM_MAX_LIFETIME_MS);

      req.signal.addEventListener("abort", closeStream);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
