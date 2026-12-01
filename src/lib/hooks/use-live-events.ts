"use client";

import { useEffect, useRef, useState } from "react";

export interface LiveOutboxPayload {
  id: string;
  topic: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

const DEFAULT_TOPICS = [
  "order.created",
  "order.updated",
  "order.cancelled",
  "kitchen.ticket.created",
  "kitchen.item.updated",
  "kitchen.order.ready",
  "table.updated",
  "table.assigned",
  "table.cleaned",
  "waiter.alert",
  "host.walkin.seated",
  "bill.settled",
  "bill.refunded",
  "qr.order.pending",
];

export function useLiveEvents(
  onEvent: (ev: LiveOutboxPayload) => void,
  topics: string[] = DEFAULT_TOPICS,
) {
  const [connected, setConnected] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const callbackRef = useRef(onEvent);
  const topicsKey = topics.join(",");

  useEffect(() => {
    callbackRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const source = new EventSource("/api/events/stream");
    const activeTopics = topicsKey ? topicsKey.split(",") : DEFAULT_TOPICS;

    const handleConnected = () => setConnected(true);
    source.addEventListener("connected", handleConnected);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);

    const listener = (e: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(e.data) as LiveOutboxPayload;
        setLastEventAt(parsed.createdAt);
        callbackRef.current(parsed);
      } catch {
        // ignore parse error
      }
    };

    for (const topic of activeTopics) {
      source.addEventListener(topic, listener as EventListener);
    }

    return () => {
      source.removeEventListener("connected", handleConnected);
      for (const topic of activeTopics) {
        source.removeEventListener(topic, listener as EventListener);
      }
      source.close();
    };
  }, [topicsKey]);

  return { connected, lastEventAt };
}
