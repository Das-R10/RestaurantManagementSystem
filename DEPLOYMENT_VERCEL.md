# TableOps AI — Vercel Production Deployment Guide & Checklist

> **Important:** Do **not** deploy to Vercel production until all required environment variables (`DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `CRON_SECRET`, `NEXT_PUBLIC_APP_URL`) are provisioned in Vercel Project Settings and verified.

---

## 1. Environment Variables Audit & Configuration

See [`.env.example`](file:///.env.example) for the complete variable template.

| Variable | Required in Prod | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | **Yes** | Server | **Pooled** PostgreSQL connection string (`?sslmode=require&pgbouncer=true&connection_limit=5`) used by serverless functions (`src/lib/db.ts`). |
| `DIRECT_URL` | **Yes** | Build / CLI | **Unpooled** direct PostgreSQL URL used by `prisma migrate deploy` (`prisma/schema.prisma`). |
| `AUTH_SECRET` | **Yes** | Server | HMAC-SHA256 signing secret for `tableops_session` cookies (`src/lib/auth.ts`). Production throws if missing or shorter than 16 chars. |
| `CRON_SECRET` | **Yes** | Server / Cron | Bearer token protecting `/api/jobs/run` (`GET` from Vercel Cron and `POST` external triggers). |
| `NEXT_PUBLIC_APP_URL` | **Recommended** | Server & Client | Canonical `https://...` origin used when generating printable HMAC-signed Table QR URLs (`src/app/qr/page.tsx`). |
| `WHATSAPP_CLOUD_API_TOKEN` | Optional | Server | Meta Graph API bearer token for outbound live WhatsApp messages (`src/lib/messaging/whatsapp.ts`). Without it, messages stay in Interactive Sandbox mode. |
| `WHATSAPP_VERIFY_TOKEN` | Optional | Server | Global Meta webhook challenge fallback token (`GET /api/webhooks/whatsapp`). Can also be configured per tenant in `TenantSettings.whatsappVerifyToken`. |
| `WHATSAPP_APP_SECRET` | Optional (Prod recommended) | Server | Meta App Secret used to verify `X-Hub-Signature-256` HMAC signatures on `POST /api/webhooks/whatsapp`. |
| `ALLOW_SANDBOX_RESET_PREVIEW` | Optional (`false`) | Server | Must remain `false` / unset in production so `/api/auth/reset-password` never returns reset tokens in JSON responses. |

### Localhost Audit Summary
- **Zero hardcoded database URLs** exist in `src/` or `prisma/`. Local `.env` is gitignored via `.gitignore`.
- `src/app/qr/page.tsx` resolves `NEXT_PUBLIC_APP_URL`, then `x-forwarded-host` + `x-forwarded-proto`, without defaulting production QR links to `localhost`.
- Session cookies (`tableops_session`) automatically enforce `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/` over HTTPS / `VERCEL=1` (`getSessionCookieOptions` in `src/lib/auth.ts`).

---

## 2. Database, Connection Pooling & Migrations

- **Prisma Schema (`prisma/schema.prisma`)**: Configured with `url = env("DATABASE_URL")`, `directUrl = env("DIRECT_URL")`, and `shadowDatabaseUrl = env("SHADOW_DATABASE_URL")`.
- **Singleton Pooling (`src/lib/db.ts`)**: `globalForPrisma.prisma` is cached unconditionally across warm serverless / Fluid Compute isolates to prevent exhausting hosted PostgreSQL connections.
- **Recommended Connection Settings**:
  - Use Neon / Supabase / RDS Proxy **transaction pooler** for `DATABASE_URL` with `connection_limit=5` (prevents N concurrent serverless instances from saturating Postgres `max_connections`).
  - Point `DIRECT_URL` to the non-pooled endpoint for schema migrations.
- **Production Migrations**:
  - `package.json` includes `"postinstall": "prisma generate"`, `"db:migrate:deploy": "prisma migrate deploy"`, and `"vercel-build": "prisma migrate deploy && prisma generate && next build"`.
  - Set Vercel **Build Command** to `npm run vercel-build` (or run `npx prisma migrate deploy` in a pre-deploy CI step) so pending SQL migrations in `prisma/migrations/` apply safely without running interactive `migrate dev` or destructive `db:seed`.

---

## 3. Vercel Functions, Scheduled Crons & Real-Time Boundaries

### Serverless API Compatibility
- **Cron Jobs (`vercel.json` + `/api/jobs/run`)**:
  - `src/app/api/jobs/run/route.ts` supports Vercel Cron `GET` (`Authorization: Bearer <CRON_SECRET>` + `?jobName=...`) as well as manual `POST` from authenticated executives.
  - Both paths compare `CRON_SECRET` with `crypto.timingSafeEqual`.
  - `runTenantJob` (`src/lib/jobs/runner.ts`) enforces `JobRunLog` deduplication windows (`idempotencyWindowMinutes`) and `sendNextMorningCheckIns` (`src/lib/services/reviews.ts`) checks for prior check-in messages within 24h to ensure cron retries are idempotent.
  - *Plan Note*: `vercel.json` ships with daily schedules compatible with Vercel Hobby & Pro. On **Vercel Pro** (or external schedulers like Upstash QStash / GitHub Actions), update `pre-booking-confirmations` and `waitlist-cascade` to `*/15 * * * *` so no-show releases and pre-booking confirmations run continuously during service.

### Workers & Features Requiring External Services on Vercel
1. **Persistent Real-Time Pub/Sub / WebSockets (`OutboxEvent` + `/api/events/stream`)**:
   - Vercel Serverless Functions do not support long-lived stateful WebSocket servers or indefinite open HTTP connections.
   - `/api/events/stream/route.ts` sets `maxDuration = 60`, polls PostgreSQL `OutboxEvent` every `2.5s`, and gracefully emits an `reconnect` frame at `50s` so browser `EventSource` clients recycle cleanly without `504` timeouts.
   - **Scale boundary**: Under heavy dining-room concurrency (many KDS screens + Waiter devices polling simultaneously), replace DB-polling SSE with an external pub/sub or WebSocket provider (Ably, Pusher, Supabase Realtime, or Upstash Redis).
2. **Local Thermal ESC/POS Printer Bridge (`src/lib/printing/printer.ts`)**:
   - Cloud functions on Vercel **cannot reach** local LAN thermal printers (`127.0.0.1:9100` or private restaurant subnet bridges).
   - Browser thermal printing (`window.print()` CSS) works out of the box from Waiter/KDS/Billing UIs. Automated silent thermal printing requires either exposing a local print gateway via a secure tunnel (Cloudflare Tunnel / Tailscale) or running a tiny LAN relay script that polls `/api/kds` and prints locally.
3. **Outbound WhatsApp & Meta Cloud Webhooks**:
   - Requires a verified Meta WhatsApp Business Cloud API app (`WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`) configured to point to `https://<your-domain>/api/webhooks/whatsapp`.
4. **Live Card/UPI Payment Settlement**:
   - Current UPI/Card settlement in `/billing` and `/order/[tenantSlug]` uses sandbox status recording (`UPI_SANDBOX`, `CARD_SANDBOX`). Live guest online checkout and card-terminal settlement require integrating Stripe, Razorpay, or PayNow/Adyen webhooks.
5. **Transactional Email / SMS OTP for Password Reset**:
   - Password resets currently store hashed tokens in `User.passwordResetTokenHash`. Sending reset links/OTPs to staff requires wiring Resend, Postmark, or Twilio.

---

## 4. Production Deployment Checklist

- [ ] Provision hosted PostgreSQL (e.g., Neon or Supabase) with both **pooled** (`DATABASE_URL`) and **direct** (`DIRECT_URL`) endpoints and `sslmode=require`.
- [ ] Generate cryptographically strong secrets (`openssl rand -hex 32`) for `AUTH_SECRET` and `CRON_SECRET`.
- [ ] Configure all required Environment Variables in Vercel (Production + Preview scopes).
- [ ] Set `NEXT_PUBLIC_APP_URL` to the production `https://` domain so printed QR table stickers resolve cleanly.
- [ ] Set Vercel Build Command to `npm run vercel-build` (runs `prisma migrate deploy && prisma generate && next build`).
- [ ] Confirm `npx prisma migrate status` succeeds cleanly against production DB and provision your first production `SUPER_ADMIN` / `OWNER` account cleanly (do **not** run demo `prisma/seed.ts` on live customer data unless initializing a staging sandbox).
- [ ] Verify `GET https://<domain>/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=<token>&hub.challenge=123` returns `123` and register Meta `WHATSAPP_APP_SECRET`.
- [ ] Verify `/api/webhooks/orders/[provider]` callers include `x-webhook-secret` matching `TenantSettings.webhookSecret` (enforced strictly in `NODE_ENV=production`).
- [ ] Confirm Vercel Cron executions succeed in Logs (`200 OK`, no `401`) and upgrade `pre-booking-confirmations` / `waitlist-cascade` to `*/15 * * * *` if running on Vercel Pro or QStash.
- [ ] Test login cookie persistence (`HttpOnly; Secure; SameSite=Lax`), role workspace redirects, and `/order/[tenantSlug]` guest checkout on HTTPS.

---

## 5. Recommended Upgrades for Smooth Live Restaurant Service

1. **Managed Real-Time Fan-Out (Ably / Pusher / Supabase Realtime)**: Publish `OutboxEvent` records straight to edge channels for sub-200ms zero-polling KDS ticket chimes, Waiter "Ready to Serve" alerts, and Host table-turn updates.
2. **Silent Multi-Printer LAN Print Relay**: Build a lightweight Electron/Node print agent in the restaurant back-office subscribing to KDS station tickets (`MAIN_KITCHEN`, `BAR`, `BAKERY`) and printing raw ESC/POS directly to Epson/Star network thermal printers over TCP `:9100`.
3. **KDS Audio Chimes, All-Day Prep Counters & Course Firing**: Add station-specific audio alerts on new KOT arrival, consolidated ingredient/dish "All-Day" counts during rush hours, and "Hold & Fire Course 2" waiter controls.
4. **Waiter Offline Resilience with IndexedDB + Background Sync**: Upgrade the current `localStorage` offline draft queue to IndexedDB + Service Worker Background Sync (`sync` event) with conflict resolution if a table is transferred/closed while offline.
5. **Live Payment Gateway & QR Pay-at-Table (Razorpay / Stripe)**: Connect dynamic payment intents + verified payment webhooks so UPI/Card QR storefront orders settle invoices automatically with real transaction IDs and automated refunds.
6. **Delivery Aggregator Normalization & Rider Tracking**: Add provider-specific payload adapters + signature verification for Zomato/Swiggy/GrabFood/UberEats webhooks (`externalOrderId` idempotency, menu item mapping, courier ETA).
7. **24/7 AI Voice Receptionist Integration**: Connect Twilio / Vapi / LiveKit voice agents to existing reservation availability and preorder services (`orders.ts`, `reservations.ts`) with call transcripts logged inside customer threads.
8. **Automated Shift & EOD Closing Automation**: Auto-trigger cash drawer close reminders, X/Z-report PDF exports, daily low-stock supplier PO emails/WhatsApp dispatches, and tax-ready GST/VAT monthly summaries.
9. **Observability & Error Alerting**: Add Sentry for serverless/client exception tracking, structured JSON logging, and automated alerts on failed Cron runs or webhook signature mismatches.
