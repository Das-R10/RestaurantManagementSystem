export interface KotPrintableTicket {
  venueName: string;
  ticketNumber: string;
  orderNumber: string;
  stationName: string;
  printerName?: string | null;
  channel: string;
  fulfillmentType: string;
  tableCode?: string | null;
  priority: string;
  createdAt: string;
  items: Array<{
    itemName: string;
    quantity: number;
    modifiers?: string | null;
    notes?: string | null;
  }>;
}

export interface ReceiptPrintableInvoice {
  venueName: string;
  venueAddress: string;
  currencySymbol: string;
  invoiceNumber: string;
  orderNumber: string;
  tableCode?: string | null;
  customerName: string;
  closedAt: string;
  items: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  discountAmount: number;
  serviceCharge: number;
  taxAmount: number;
  taxLabel?: string;
  totalAmount: number;
  paidAmount: number;
  paymentMethods: string[];
}

export function buildEscPosKotText(ticket: KotPrintableTicket): string {
  const lines: string[] = [
    "================================",
    `KOT: ${ticket.ticketNumber} (${ticket.stationName})`,
    `${ticket.venueName}`,
    `Order: ${ticket.orderNumber} | ${ticket.channel}`,
    ticket.tableCode ? `TABLE: ${ticket.tableCode}` : `TYPE: ${ticket.fulfillmentType}`,
    `Priority: ${ticket.priority} | ${new Date(ticket.createdAt).toLocaleTimeString()}`,
    "--------------------------------",
  ];

  for (const item of ticket.items) {
    lines.push(`${item.quantity}x ${item.itemName}`);
    if (item.modifiers) lines.push(`   > ${item.modifiers}`);
    if (item.notes) lines.push(`   NOTE: ${item.notes}`);
  }

  lines.push("================================");
  return lines.join("\n");
}

export function buildEscPosReceiptText(inv: ReceiptPrintableInvoice): string {
  const sym = inv.currencySymbol;
  const lines: string[] = [
    "================================",
    inv.venueName.toUpperCase(),
    inv.venueAddress,
    "--------------------------------",
    `Invoice: ${inv.invoiceNumber} | Order: ${inv.orderNumber}`,
    inv.tableCode ? `Table: ${inv.tableCode} | Guest: ${inv.customerName}` : `Guest: ${inv.customerName}`,
    `Date: ${new Date(inv.closedAt).toLocaleString()}`,
    "--------------------------------",
  ];

  for (const item of inv.items) {
    lines.push(`${item.quantity}x ${item.description}  ${sym}${item.lineTotal.toFixed(2)}`);
  }

  lines.push("--------------------------------");
  lines.push(`Subtotal:        ${sym}${inv.subtotal.toFixed(2)}`);
  if (inv.discountAmount > 0) lines.push(`Discount:       -${sym}${inv.discountAmount.toFixed(2)}`);
  if (inv.serviceCharge > 0) lines.push(`Service Charge:  ${sym}${inv.serviceCharge.toFixed(2)}`);
  if (inv.taxAmount > 0) lines.push(`${inv.taxLabel ?? "Tax"}:            ${sym}${inv.taxAmount.toFixed(2)}`);
  lines.push(`TOTAL:           ${sym}${inv.totalAmount.toFixed(2)}`);
  lines.push(`PAID:            ${sym}${inv.paidAmount.toFixed(2)} (${inv.paymentMethods.join(", ")})`);
  lines.push("================================");
  lines.push("Thank you for dining with us!");
  return lines.join("\n");
}

export async function dispatchToEscPosBridge(
  bridgeUrl: string | null | undefined,
  payload: { type: "KOT" | "RECEIPT"; printerName?: string | null; text: string },
): Promise<{ mode: "BROWSER" | "ESCPOS_BRIDGE"; delivered: boolean; note: string }> {
  if (!bridgeUrl?.trim()) {
    return { mode: "BROWSER", delivered: true, note: "Prepared for browser thermal print" };
  }
  try {
    const res = await fetch(bridgeUrl.trim(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      return { mode: "ESCPOS_BRIDGE", delivered: true, note: "Dispatched to local ESC/POS bridge" };
    }
  } catch {
    // Fallback gracefully to browser thermal print dialog when bridge is unreachable
  }
  return {
    mode: "BROWSER",
    delivered: false,
    note: "ESC/POS bridge unreachable — use browser print fallback",
  };
}
