# RMS — Restaurant Management System

![RMS Logo](public/branding/rms-logo.png)

**RMS (Restaurant Management System)** is a modern, AI-powered, multi-tenant operating system uniting Owners, Managers, Waiters, Kitchen Staff, Hosts, and Guests in a single Next.js & PostgreSQL platform.

---

## Core Workspaces & Capabilities

- **Owner Command Center (`/`, `/dashboard`)**: Automated Morning Brief, revenue & channel telemetry, branch rollups, approvals queue, and AI Autopilot controls.
- **Manager Desk (`/manager`)**: Live dining-room overview, active orders, table occupancy, attendance monitoring, and permission-scoped management.
- **Waiter Mobile POS PWA (`/waiter`)**: Installable smartphone-first POS with interactive floor grid, table-linked digital ordering, item add/split/transfer/merge/void flows, ready-to-serve alerts, bill requests, and offline `localStorage` draft queue with UUID idempotency.
- **Station-Routed Kitchen Display (`/kds`)**: Item-level multi-station routing (`MAIN_KITCHEN`, `BEVERAGE`, `DESSERT`, `GRILL`, `BAKERY`), rush/delay indicators, duplicate-print prevention, and thermal ESC/POS KOT printing.
- **Host & Reception Desk (`/host`)**: Walk-in seating with automatic waitlist fallback, live turnover timers, reservation check-in/modification, and instant table release.
- **POS Billing & Cash Reconciliation (`/billing`)**: GST/VAT & service charge calculations, split/partial `CASH`/`UPI`/`CARD` settlement, permission-gated refunds, thermal receipts, and Cash Drawer Z-report reconciliation.
- **HMAC-Signed Table QR Ordering (`/qr`, `/order/[tenantSlug]`)**: Zero-app guest menu & checkout, cryptographic table verification, optional staff approval gate, and live item-level order tracking.
- **Workforce & Access Control (`/employees`, `/profile`)**: Employee ID (`EMP-*`) login, Attendance Clock In/Out, personal shift/profile views, and device session revocation.
- **SaaS Operator Console (`/super-admin`)**: Multi-tenant restaurant directory, tenant lifecycle toggles, subscription & integration health views, and authorized branch switching.
- **AI Operations & Automation**: WhatsApp booking/ordering assistant, automated no-show release + waitlist backfill, 1–3 star private review escalation, demand-dip promos, Recipe BOM deduction, and auto-drafted supplier POs.

---

## Tech Stack

- **Framework**: Next.js 16 (App Router, Turbopack, TypeScript)
- **Database & ORM**: PostgreSQL + Prisma (`schema.prisma`, SQL migrations, non-destructive seed)
- **Auth & RBAC**: HMAC-SHA256 `HttpOnly` session cookies, server-verified `User` / `TenantMembership` / `DeviceRegistration` checks
- **Real-Time Events**: PostgreSQL Transactional `OutboxEvent` + SSE (`/api/events/stream`)
- **UI**: Tailwind CSS, Inter & JetBrains Mono, Terracotta (`#C2410C`), Deep Charcoal (`#29211D`), Warm Off-White (`#FAFAF9`)
- **Testing**: Vitest (`operations.test.ts`, `os-workflows.test.ts`, `navigation.test.ts`)

---

## Quick Start (Local Development)

1. **Copy environment template:**
   ```bash
   cp .env.example .env
   ```
   *(Or use local Prisma Postgres: `npx prisma dev -n hotel -P 51214 -p 51213 --shadow-db-port 51215`)*

2. **Install & prepare database:**
   ```bash
   npm install
   npx prisma migrate deploy
   npm run db:seed
   ```

3. **Run development server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000/login`.

---

## Demo Venues & Accounts (Password: `demo1234`)

- **Brew & Crumb Cafe (`brew-and-crumb`)**: `aarav@brewandcrumb.in` (`OWNER`), `meera@brewandcrumb.in` (`MANAGER`), `waiter@brewandcrumb.in` / `EMP-BC-W1` (`WAITER`), `host@brewandcrumb.in` / `EMP-BC-H1` (`HOST`), `kitchen@brewandcrumb.in` / `EMP-BC-K1` (`KITCHEN_STAFF`)
- **Bistro Rasa (`bistro-rasa`)**: `wei@bistrorasa.sg` (`OWNER`)
- **Guest Storefront**: `/order/brew-and-crumb`

---

## Documentation

- **Vercel Production Deployment & Env Reference**: [`DEPLOYMENT_VERCEL.md`](./DEPLOYMENT_VERCEL.md) and [`.env.example`](./.env.example)
- **POS Terminals, KDS Tablets & Thermal Printers**: [`HARDWARE.md`](./HARDWARE.md)

---

## Verification Commands

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```
