export function formatCurrency(amount: number, symbol: string, decimals?: number): string {
  const digits = decimals ?? (symbol === "₹" ? 0 : 2);
  return `${symbol}${amount.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function formatTimeShort(dateInput: Date | string, timezone = "UTC"): string {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: timezone,
    }).format(date);
  } catch {
    return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  }
}

export function formatDateTimeShort(dateInput: Date | string, timezone = "UTC"): string {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: timezone,
    }).format(date);
  } catch {
    return date.toLocaleString("en-US");
  }
}

export function minutesAgoLabel(dateInput: Date | string): string {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const diffMins = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const hours = Math.floor(diffMins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
