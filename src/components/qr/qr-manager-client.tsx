"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QrCode, Printer, RefreshCw, ShieldCheck, ExternalLink, CheckCircle2 } from "lucide-react";
import { Button, Card, SectionHeader, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency } from "@/lib/format";

interface QrCardDTO {
  id: string;
  floorTableId: string;
  tableCode: string;
  zone: string;
  capacity: number;
  scanCount: number;
  relativeUrl: string;
  svg: string;
}

interface PendingQrOrderDTO {
  id: string;
  orderNumber: string;
  tableCode: string | null;
  customerName: string;
  total: number;
  createdAt: string;
  items: Array<{ id: string; itemName: string; quantity: number }>;
}

export function QrManagerClient({
  tenantName,
  currencySymbol,
  canConfigure,
  requireQrOrderApproval,
  cards,
  pendingOrders,
}: {
  tenantName: string;
  currencySymbol: string;
  canConfigure: boolean;
  requireQrOrderApproval: boolean;
  cards: QrCardDTO[];
  pendingOrders: PendingQrOrderDTO[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function postQrAction(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      await fetch("/api/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="no-print">
        <SectionHeader
          title={`${tenantName} · Signed Table QR Ordering`}
          subtitle="Tamper-proof HMAC-signed table QR codes routing directly into KDS, inventory & billing."
          action={
            <div className="flex flex-wrap items-center gap-2">
              {canConfigure && (
                <Button
                  size="sm"
                  variant={requireQrOrderApproval ? "primary" : "outline"}
                  disabled={busy}
                  onClick={() =>
                    postQrAction({
                      action: "TOGGLE_APPROVAL_GATE",
                      requireQrOrderApproval: !requireQrOrderApproval,
                    })
                  }
                >
                  <ShieldCheck className="h-4 w-4" />
                  {requireQrOrderApproval ? "Approval Required: ON" : "Auto-Fire to KDS: ON"}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Table Tents
              </Button>
            </div>
          }
        />
      </div>

      {pendingOrders.length > 0 && (
        <Card className="no-print border-amber-300 bg-amber-50/50 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-amber-950">
            QR Orders Awaiting Staff Verification ({pendingOrders.length})
          </h2>
          {pendingOrders.map((ord) => (
            <div
              key={ord.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white p-3 text-xs"
            >
              <div>
                <p className="font-semibold">
                  <span className="font-mono">{ord.orderNumber}</span> · Table {ord.tableCode ?? "—"} ·{" "}
                  {ord.customerName}
                </p>
                <p className="text-[#57534E]">
                  {ord.items.map((i) => `${i.quantity}× ${i.itemName}`).join(", ")} ·{" "}
                  {formatCurrency(ord.total, currencySymbol)}
                </p>
              </div>
              <Button
                size="sm"
                variant="emerald"
                disabled={busy}
                onClick={() => postQrAction({ action: "APPROVE_QR_ORDER", orderId: ord.id })}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Fire to Kitchen
              </Button>
            </div>
          ))}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {cards.map((card) => (
          <Card key={card.id} className="flex flex-col items-center p-5 text-center">
            <div className="mb-2 flex w-full items-center justify-between">
              <span className="font-mono text-base font-bold">{card.tableCode}</span>
              <StatusBadge tone="slate">
                {card.zone} · {card.capacity}p
              </StatusBadge>
            </div>

            <div
              className="my-2 rounded-xl border border-[#E7E5E4] bg-white p-2"
              dangerouslySetInnerHTML={{ __html: card.svg }}
            />

            <p className="mt-1 text-xs font-medium text-[#1C1917]">Scan to Order · {tenantName}</p>
            <p className="font-mono text-[11px] text-[#57534E]">Scans: {card.scanCount}</p>

            <div className="no-print mt-3 flex w-full gap-2">
              <Link href={card.relativeUrl} target="_blank" className="flex-1">
                <Button size="sm" variant="outline" className="w-full">
                  <ExternalLink className="h-3.5 w-3.5" /> Test Scan
                </Button>
              </Link>
              {canConfigure && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  title="Rotate table QR signature"
                  onClick={() => postQrAction({ action: "REGENERATE_QR", floorTableId: card.floorTableId })}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>

      {cards.length === 0 && (
        <Card className="p-10 text-center text-xs text-[#57534E]">
          <QrCode className="mx-auto h-8 w-8 text-[#57534E]" />
          <p className="mt-2">Add floor tables in Floor Plan Builder to generate signed QR cards.</p>
        </Card>
      )}
    </div>
  );
}
