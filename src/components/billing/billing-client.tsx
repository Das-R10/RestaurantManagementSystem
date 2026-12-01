"use client";

import React, { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ReceiptText,
  CreditCard,
  Printer,
  RotateCcw,
  Percent,
  Wallet,
  CheckCircle2,
  Wifi,
} from "lucide-react";
import { Button, Card, SectionHeader, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency } from "@/lib/format";
import { useLiveEvents } from "@/lib/hooks/use-live-events";

interface TaxConfigDTO {
  id: string;
  name: string;
  gstMode: boolean;
  cgstRate: number;
  sgstRate: number;
  vatRate: number;
  serviceChargeRate: number;
  inclusiveOfTax: boolean;
  isDefault: boolean;
}

interface UnbilledOrderDTO {
  id: string;
  orderNumber: string;
  channel: string;
  tableCodeSnapshot: string | null;
  customerName: string;
  status: string;
  subtotal: number;
  total: number;
  items: Array<{ id: string; itemName: string; quantity: number; unitPrice: number }>;
}

interface InvoiceDTO {
  id: string;
  invoiceNumber: string;
  orderNumber: string;
  tableCode: string | null;
  customerName: string;
  subtotal: number;
  discountAmount: number;
  serviceCharge: number;
  taxAmount: number;
  taxBreakdownJson: Record<string, number> | null;
  totalAmount: number;
  paidAmount: number;
  status: string;
  createdAt: string;
  closedAt: string | null;
  items: Array<{ id: string; description: string; quantity: number; lineTotal: number }>;
  payments: Array<{
    id: string;
    method: string;
    amount: number;
    status: string;
    referenceCode: string | null;
    refundedAmount: number;
  }>;
}

interface DrawerDTO {
  id: string;
  openingFloat: number;
  expectedCash: number;
  countedCash: number | null;
  variance: number | null;
  status: string;
  openedAt: string;
  closedAt: string | null;
}

export function BillingClient({
  tenantName,
  currencySymbol,
  canIssueRefunds,
  canManageSettings,
  taxConfigs,
  unbilledOrders,
  invoices,
  drawerSessions,
  todaySummary,
}: {
  tenantName: string;
  currencySymbol: string;
  canIssueRefunds: boolean;
  canManageSettings: boolean;
  taxConfigs: TaxConfigDTO[];
  unbilledOrders: UnbilledOrderDTO[];
  invoices: InvoiceDTO[];
  drawerSessions: DrawerDTO[];
  todaySummary: { cash: number; upi: number; card: number; refunded: number };
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"register" | "invoices" | "tax" | "drawer">("register");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [printableReceipt, setPrintableReceipt] = useState<string | null>(null);

  const [discountByOrder, setDiscountByOrder] = useState<Record<string, number>>({});
  const [payMethodByInv, setPayMethodByInv] = useState<Record<string, "CASH" | "UPI" | "CARD" | "SPLIT">>({});
  const [payAmountByInv, setPayAmountByInv] = useState<Record<string, number>>({});
  const [refundReasonByPay, setRefundReasonByPay] = useState<Record<string, string>>({});

  // Tax form
  const activeDefaultTax = taxConfigs.find((t) => t.isDefault) ?? taxConfigs[0];
  const [taxName, setTaxName] = useState(activeDefaultTax?.name ?? "Restaurant GST (5%)");
  const [gstMode, setGstMode] = useState(activeDefaultTax?.gstMode ?? true);
  const [cgstRate, setCgstRate] = useState(activeDefaultTax?.cgstRate ?? 2.5);
  const [sgstRate, setSgstRate] = useState(activeDefaultTax?.sgstRate ?? 2.5);
  const [vatRate, setVatRate] = useState(activeDefaultTax?.vatRate ?? 0);
  const [serviceChargeRate, setServiceChargeRate] = useState(activeDefaultTax?.serviceChargeRate ?? 0);
  const [inclusiveOfTax, setInclusiveOfTax] = useState(activeDefaultTax?.inclusiveOfTax ?? false);

  // Cash Drawer
  const [openingFloat, setOpeningFloat] = useState(2000);
  const [countedCash, setCountedCash] = useState(0);

  const onLiveEvent = useCallback(() => {
    router.refresh();
  }, [router]);

  const { connected: sseConnected } = useLiveEvents(onLiveEvent);

  async function callBillingApi(payload: Record<string, unknown>, msg?: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: { receiptText?: string };
      };
      if (!json.ok) {
        setFeedback(json.error ?? "Billing operation failed");
        return false;
      }
      if (json.data?.receiptText) {
        setPrintableReceipt(json.data.receiptText);
        setTimeout(() => window.print(), 150);
      }
      if (msg) setFeedback(msg);
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  const openInvoices = invoices.filter((i) => i.status === "OPEN" || i.status === "PARTIALLY_PAID");
  const openDrawer = drawerSessions.find((d) => d.status === "OPEN");

  return (
    <div className="space-y-6">
      {printableReceipt && (
        <pre className="hidden print:block whitespace-pre-wrap font-mono text-xs text-black">
          {printableReceipt}
        </pre>
      )}

      <div className="no-print space-y-6">
        <SectionHeader
          title={`${tenantName} · POS Billing & Cash Reconciliation`}
          subtitle="Generate GST/VAT bills, accept Cash/UPI/Card & split tenders, issue thermal receipts, and close daily registers."
          action={
            <StatusBadge tone={sseConnected ? "emerald" : "amber"}>
              <Wifi className="h-3 w-3" /> {sseConnected ? "Live POS Sync" : "Connected"}
            </StatusBadge>
          }
        />

        {feedback && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card className="p-4">
            <p className="text-xs text-[#57534E]">Today Cash</p>
            <p className="mt-1 font-mono text-xl font-semibold">
              {formatCurrency(todaySummary.cash, currencySymbol)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-[#57534E]">Today UPI</p>
            <p className="mt-1 font-mono text-xl font-semibold text-[#047857]">
              {formatCurrency(todaySummary.upi, currencySymbol)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-[#57534E]">Today Card</p>
            <p className="mt-1 font-mono text-xl font-semibold">
              {formatCurrency(todaySummary.card, currencySymbol)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-[#57534E]">Open Unpaid Bills</p>
            <p className="mt-1 font-mono text-xl font-semibold text-[#C2410C]">
              {openInvoices.length + unbilledOrders.length}
            </p>
          </Card>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-[#E7E5E4] pb-2">
          {(
            [
              ["register", "Active Checkout", CreditCard],
              ["invoices", "Paid Receipts & Refunds", ReceiptText],
              ["tax", "GST / Tax Rules", Percent],
              ["drawer", "Cash Drawer & Z-Report", Wallet],
            ] as Array<[typeof tab, string, React.ComponentType<{ className?: string }>]>
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                tab === id
                  ? "bg-[#1C1917] text-white"
                  : "border border-[#E7E5E4] bg-white text-[#57534E]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>

        {/* TAB 1: ACTIVE CHECKOUT */}
        {tab === "register" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="p-5 lg:col-span-5 space-y-3">
              <h2 className="text-sm font-semibold">Ready for Bill ({unbilledOrders.length})</h2>
              {unbilledOrders.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#57534E]">All orders have active or settled bills.</p>
              ) : (
                unbilledOrders.map((ord) => (
                  <div key={ord.id} className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-semibold">
                          <span className="font-mono">{ord.orderNumber}</span>
                          {ord.tableCodeSnapshot ? ` · Table ${ord.tableCodeSnapshot}` : ""}
                        </p>
                        <p className="text-xs text-[#57534E]">
                          {ord.customerName} · {ord.channel} · {ord.status}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-bold">
                        {formatCurrency(ord.total, currencySymbol)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        placeholder="Discount amt"
                        value={discountByOrder[ord.id] ?? ""}
                        onChange={(e) =>
                          setDiscountByOrder((prev) => ({ ...prev, [ord.id]: Number(e.target.value) }))
                        }
                        className="h-8 w-28 rounded border border-[#E7E5E4] bg-white px-2 font-mono text-xs"
                      />
                      <Button
                        size="sm"
                        className="flex-1"
                        disabled={busy}
                        onClick={() =>
                          callBillingApi(
                            {
                              action: "GENERATE_INVOICE",
                              orderId: ord.id,
                              discountAmount: discountByOrder[ord.id] ?? 0,
                              discountReason: (discountByOrder[ord.id] ?? 0) > 0 ? "POS discount" : undefined,
                            },
                            `Generated bill for ${ord.orderNumber}`,
                          )
                        }
                      >
                        Generate Bill
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Card>

            <Card className="p-5 lg:col-span-7 space-y-3">
              <h2 className="text-sm font-semibold">Open Invoices &amp; Split Payments ({openInvoices.length})</h2>
              {openInvoices.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#57534E]">No open invoices awaiting payment.</p>
              ) : (
                openInvoices.map((inv) => {
                  const balance = Math.max(0, Number((inv.totalAmount - inv.paidAmount).toFixed(2)));
                  const method = payMethodByInv[inv.id] ?? "UPI";
                  const payAmt = payAmountByInv[inv.id] ?? balance;
                  return (
                    <div key={inv.id} className="rounded-xl border border-[#E7E5E4] p-4 space-y-3">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-base font-bold">{inv.invoiceNumber}</span>
                            <StatusBadge tone="amber">{inv.status}</StatusBadge>
                            {inv.tableCode && <StatusBadge tone="slate">Table {inv.tableCode}</StatusBadge>}
                          </div>
                          <p className="text-xs text-[#57534E]">
                            Order {inv.orderNumber} · {inv.customerName}
                          </p>
                        </div>
                        <div className="text-right font-mono text-xs">
                          <p>Subtotal: {formatCurrency(inv.subtotal, currencySymbol)}</p>
                          {inv.discountAmount > 0 && (
                            <p className="text-[#047857]">-{formatCurrency(inv.discountAmount, currencySymbol)}</p>
                          )}
                          <p>Tax: {formatCurrency(inv.taxAmount, currencySymbol)}</p>
                          <p className="text-sm font-bold text-[#1C1917]">
                            Balance: {formatCurrency(balance, currencySymbol)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(["UPI", "CASH", "CARD", "SPLIT"] as const).map((m) => (
                          <button
                            key={m}
                            onClick={() => setPayMethodByInv((prev) => ({ ...prev, [inv.id]: m }))}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                              method === m
                                ? "bg-[#1C1917] text-white"
                                : "border border-[#E7E5E4] bg-white text-[#57534E]"
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                        <input
                          type="number"
                          step="0.01"
                          min={0.01}
                          max={balance}
                          value={payAmt}
                          onChange={(e) =>
                            setPayAmountByInv((prev) => ({ ...prev, [inv.id]: Number(e.target.value) }))
                          }
                          className="h-9 w-28 rounded-lg border border-[#E7E5E4] px-2 font-mono text-sm"
                        />
                        <Button
                          variant="emerald"
                          disabled={busy || balance <= 0}
                          onClick={() =>
                            callBillingApi(
                              {
                                action: "SETTLE_PAYMENT",
                                invoiceId: inv.id,
                                method,
                                amount: payAmt,
                              },
                              `Recorded ${method} payment on ${inv.invoiceNumber}`,
                            )
                          }
                        >
                          <CheckCircle2 className="h-4 w-4" /> Settle Payment
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </Card>
          </div>
        )}

        {/* TAB 2: PAID RECEIPTS & REFUNDS */}
        {tab === "invoices" && (
          <Card className="divide-y divide-[#E7E5E4]">
            {invoices.map((inv) => (
              <div key={inv.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold">{inv.invoiceNumber}</span>
                      <StatusBadge tone={inv.status === "PAID" ? "emerald" : inv.status === "REFUNDED" ? "rose" : "amber"}>
                        {inv.status}
                      </StatusBadge>
                    </div>
                    <p className="text-xs text-[#57534E]">
                      {inv.orderNumber} · {inv.customerName} · Paid {formatCurrency(inv.paidAmount, currencySymbol)} /{" "}
                      {formatCurrency(inv.totalAmount, currencySymbol)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => callBillingApi({ action: "PRINT_RECEIPT", invoiceId: inv.id })}
                  >
                    <Printer className="h-3.5 w-3.5" /> Thermal Receipt
                  </Button>
                </div>

                {inv.payments.length > 0 && (
                  <div className="space-y-1.5">
                    {inv.payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAFAF9] px-3 py-2 text-xs"
                      >
                        <span className="font-mono">
                          {p.method} · {formatCurrency(p.amount, currencySymbol)} · {p.status}
                          {p.refundedAmount > 0 ? ` (Refunded ${formatCurrency(p.refundedAmount, currencySymbol)})` : ""}
                        </span>
                        {canIssueRefunds && p.amount - p.refundedAmount > 0 && (
                          <div className="flex items-center gap-1.5">
                            <input
                              placeholder="Refund reason"
                              value={refundReasonByPay[p.id] ?? ""}
                              onChange={(e) =>
                                setRefundReasonByPay((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              className="h-7 w-32 rounded border border-[#E7E5E4] bg-white px-2 text-[11px]"
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy || (refundReasonByPay[p.id]?.trim().length ?? 0) < 2}
                              onClick={() =>
                                callBillingApi(
                                  {
                                    action: "REFUND_PAYMENT",
                                    paymentId: p.id,
                                    amount: p.amount - p.refundedAmount,
                                    reason: refundReasonByPay[p.id]!.trim(),
                                  },
                                  "Refund processed",
                                )
                              }
                            >
                              <RotateCcw className="h-3 w-3" /> Refund
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </Card>
        )}

        {/* TAB 3: TAX CONFIG */}
        {tab === "tax" && (
          <Card className="p-5 space-y-4">
            <h2 className="text-sm font-semibold">GST &amp; International Tax Configuration</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-[#57534E]">Tax Profile Name</label>
                <input
                  value={taxName}
                  onChange={(e) => setTaxName(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#57534E]">Mode</label>
                <select
                  value={gstMode ? "GST" : "VAT"}
                  onChange={(e) => setGstMode(e.target.value === "GST")}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                >
                  <option value="GST">Indian GST (CGST + SGST)</option>
                  <option value="VAT">Single Tax / VAT</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={inclusiveOfTax}
                    onChange={(e) => setInclusiveOfTax(e.target.checked)}
                  />
                  Menu prices inclusive of tax
                </label>
              </div>

              {gstMode ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs text-[#57534E]">CGST %</label>
                    <input
                      type="number"
                      step="0.5"
                      value={cgstRate}
                      onChange={(e) => setCgstRate(Number(e.target.value))}
                      className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#57534E]">SGST %</label>
                    <input
                      type="number"
                      step="0.5"
                      value={sgstRate}
                      onChange={(e) => setSgstRate(Number(e.target.value))}
                      className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="mb-1 block text-xs text-[#57534E]">Tax / VAT %</label>
                  <input
                    type="number"
                    step="0.5"
                    value={vatRate}
                    onChange={(e) => setVatRate(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs text-[#57534E]">Service Charge %</label>
                <input
                  type="number"
                  step="0.5"
                  value={serviceChargeRate}
                  onChange={(e) => setServiceChargeRate(Number(e.target.value))}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm"
                />
              </div>
            </div>
            {canManageSettings && (
              <Button
                disabled={busy}
                onClick={() =>
                  callBillingApi(
                    {
                      action: "SAVE_TAX_CONFIG",
                      taxConfigId: activeDefaultTax?.id,
                      name: taxName,
                      gstMode,
                      cgstRate,
                      sgstRate,
                      vatRate,
                      serviceChargeRate,
                      inclusiveOfTax,
                    },
                    "Tax configuration saved",
                  )
                }
              >
                Save Tax Configuration
              </Button>
            )}
          </Card>
        )}

        {/* TAB 4: CASH DRAWER */}
        {tab === "drawer" && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Card className="p-5 space-y-4">
              <h2 className="text-sm font-semibold">Cash Drawer Shift Control</h2>
              {!openDrawer ? (
                <div className="space-y-3">
                  <label className="block text-xs text-[#57534E]">Opening Cash Float</label>
                  <input
                    type="number"
                    min={0}
                    value={openingFloat}
                    onChange={(e) => setOpeningFloat(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm"
                  />
                  <Button
                    disabled={busy}
                    onClick={() =>
                      callBillingApi({ action: "OPEN_CASH_DRAWER", openingFloat }, "Cash drawer session opened")
                    }
                  >
                    Open Cash Drawer
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <StatusBadge tone="emerald">Drawer Open Since {new Date(openDrawer.openedAt).toLocaleTimeString()}</StatusBadge>
                  <p className="font-mono text-xs text-[#57534E]">
                    Opening Float: {formatCurrency(openDrawer.openingFloat, currencySymbol)}
                  </p>
                  <label className="block text-xs text-[#57534E]">Actual Counted Cash at Close</label>
                  <input
                    type="number"
                    min={0}
                    value={countedCash}
                    onChange={(e) => setCountedCash(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm"
                  />
                  <Button
                    disabled={busy}
                    onClick={() =>
                      callBillingApi(
                        { action: "CLOSE_CASH_DRAWER", sessionId: openDrawer.id, countedCash },
                        "Cash drawer reconciled and Z-report closed",
                      )
                    }
                  >
                    Close Drawer &amp; Generate Z-Report
                  </Button>
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-3">
              <h2 className="text-sm font-semibold">Recent Daily Closing Reports</h2>
              {drawerSessions.map((d) => (
                <div key={d.id} className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{new Date(d.openedAt).toLocaleDateString()}</span>
                    <StatusBadge tone={d.status === "OPEN" ? "emerald" : "slate"}>{d.status}</StatusBadge>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-[#57534E]">
                    Float: {formatCurrency(d.openingFloat, currencySymbol)} · Expected:{" "}
                    {formatCurrency(d.expectedCash, currencySymbol)}
                    {d.countedCash !== null && ` · Counted: ${formatCurrency(d.countedCash, currencySymbol)}`}
                    {d.variance !== null && ` · Variance: ${formatCurrency(d.variance, currencySymbol)}`}
                  </p>
                </div>
              ))}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
