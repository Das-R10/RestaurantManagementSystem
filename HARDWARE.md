# TableOps AI — Supported Hardware & Device Pairing Guide

TableOps AI runs directly on off-the-shelf consumer and commercial hospitality hardware via responsive web views, installable Progressive Web App (PWA) manifests, browser thermal printing, and an optional local ESC/POS bridge.

## 1. Supported Devices & Recommended Setup

| Role / Station | Recommended Hardware | Setup & Orientation |
| --- | --- | --- |
| **Waiter Mobile POS (`/waiter`)** | Android Smartphone (Chrome 110+, 5"+ screen) or iOS Safari | Open `/login`, sign in with Employee ID (`EMP-xxx`), tap **Install App** (or Chrome `Add to Home Screen`) for standalone PWA mode. Portrait orientation, zero horizontal scroll, offline draft storage. |
| **Kitchen Display (`/kds`)** | 10"–15" Android Tablet, iPad, or All-in-One Touch Display | Open `/kds` in **Landscape orientation**. Enable guided access / screen stay-awake in tablet OS settings. Select dedicated station tab (`Main Kitchen`, `Beverage`, `Dessert`, `Grill`, `Bakery`). |
| **Host Reception (`/host`)** | iPad, Android Tablet, or Reception Laptop/Monitor | Open `/host` beside the restaurant entrance. Keeps floor plan turnover timers and walk-in seating synchronized live with Waiter devices. |
| **POS Billing & Cashier (`/billing`)** | Windows PC, Touchscreen POS Terminal, Mac, or Tablet | Connect standard USB/LAN 80mm thermal receipt printer to OS print queue or local ESC/POS bridge. Supports Cash Drawer tracking, UPI, and Card sandbox checkout. |
| **Table QR Ordering (`/order/[slug]`)** | Guest Smartphones (iOS/Android Camera) | Print signed table cards from `/qr` onto laminated cards or table tents. No customer login or app download required. |

## 2. Thermal Printer & ESC/POS Configuration

### Mode A — Browser Thermal Print (Zero Extra Software)
1. Pair your 80mm or 58mm thermal printer as a standard printer in Windows, macOS, Android, or iPadOS.
2. In `/kds` (**Print KOT**) or `/billing` (**Thermal Receipt**), click Print.
3. TableOps AI formats compact `@media print` 80mm plain monospace tickets/receipts automatically.
4. KDS tickets include duplicate-print detection (`printCount`) so staff are alerted before reprinting an already-printed KOT.

### Mode B — Optional Local ESC/POS Print Bridge
1. Run a lightweight local HTTP print agent on the kitchen/cashier LAN PC listening on e.g. `http://192.168.1.50:9100/print`.
2. Save that URL in `TenantSettings.escposBridgeUrl` (Settings UI or API).
3. TableOps AI dispatches `{ type: "KOT" | "RECEIPT", printerName, text }` JSON payloads directly to the local bridge and automatically falls back to Browser Print if the local bridge is unreachable.

## 3. Offline Resilience & Device Session Security
- Waiter POS checks `navigator.onLine` continuously and queues offline order drafts locally under a tenant-scoped store with a UUID `clientIdempotencyKey`.
- Reconnecting never creates silent duplicates — syncing enforces database unique key `(tenantId, clientIdempotencyKey)`.
- Owners and Managers can inspect active terminals and revoke compromised devices or bump employee `sessionVersion` anytime in `/employees` -> **Active Devices**.
