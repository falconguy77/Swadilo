# TablePass — Nepal Dining Deals (Production-Ready MVP)

TablePass is a hyperlocal dining-deals web app tailored for **Nepal** (**Kathmandu, Pokhara, and Biratnagar**). Diners subscribe via **Stripe Checkout** to unlock 2-for-1 offers and generate short-lived QR codes / 6-character backup codes. Restaurant partners manage their own venues and verify codes atomically. Administrators moderate listings, view members, and inspect redemption logs.

## Architecture Overview
- **Frontend**: React 19 + TypeScript + Tailwind CSS + Leaflet/OpenStreetMap (`/`, `/deal/:dealId`, `/history`, `/partner`, `/admin`, `/billing/success`, `/billing/cancel`).
- **Backend API**: Express 4 (`server.ts`) with `helmet`, strict CORS allowlist, `express-rate-limit`, Zod request validation, bcryptjs (cost 12) password hashing, HS256 JWT (in-memory on client), and Firebase Admin `verifyIdToken` for Google Sign-In.
- **Database**: SQLite via `better-sqlite3` (WAL mode, `busy_timeout = 5000`, foreign keys ON) storing `users`, `restaurants`, `deals`, `redemptions`, and `stripe_events`. Redemption creation and verification run inside `BEGIN IMMEDIATE` atomic transactions.
- **Payments**: Official **Stripe Checkout** (hosted payment page) and **Stripe Customer Portal** (self-serve billing/cancel). Subscription status only changes via signature-verified webhooks (`POST /api/webhook/stripe`).
- **Firestore Security Rules**: Hardened `firestore.rules` matching the exact same RBAC boundaries (prevents direct client mutation of `role`, `membershipActive`, `/redemptions`, and `/cooldowns`).

## Environment Variables
Copy `.env.example` to `.env` and populate values (never commit `.env` or expose secrets with `VITE_` prefixes):

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No (default `3000`) | HTTP server port |
| `NODE_ENV` | No (`development` / `production`) | Enables Vite dev middleware vs static `dist/` + strict CSP |
| `APP_URL` | Yes in prod | Public HTTPS origin used for CORS allowlist and Stripe return URLs |
| `SQLITE_DB_PATH` | No (default `./data/tablepass.sqlite`) | SQLite database file path |
| `JWT_SECRET` | Yes in prod | Long random secret used to sign HS256 email/password session tokens |
| `ADMIN_EMAIL` | Yes | Email automatically assigned `admin` role on verified Google Sign-In |
| `STRIPE_SECRET_KEY` | For billing | Stripe secret key (`sk_test_...` / `sk_live_...`) |
| `STRIPE_WEBHOOK_SECRET` | For billing | Stripe signing secret (`whsec_...`) from Dashboard or Stripe CLI |
| `STRIPE_PRICE_ID_MONTHLY` | For billing | Recurring monthly Price ID (`price_...`) allowlisted server-side |
| `STRIPE_PRICE_ID_ANNUAL` | For billing | Recurring annual Price ID (`price_...`) allowlisted server-side |
| `GEMINI_API_KEY` | Optional | Injected automatically by AI Studio runtime if used |

## Local Run & Build Commands

```bash
# Install dependencies
npm install

# Run development server (Express API + Vite middleware on port 3000)
npm run dev

# Build frontend (dist/) and bundle server (server.js)
npm run build

# Run production server
npm start
```

## Stripe Test-Mode Webhook Forwarding
Install the Stripe CLI, authenticate, and forward webhook events to your local server:

```bash
stripe login
stripe listen --forward-to http://localhost:3000/api/webhook/stripe
```

Copy the printed `whsec_...` signing secret into `STRIPE_WEBHOOK_SECRET` in `.env`, restart the server, and verify all 5 webhook events:
- `checkout.session.completed` → saves `stripe_customer_id`, sets `subscription_status = 'active'`
- `invoice.payment_succeeded` → updates `subscription_current_period_end`, keeps `'active'`
- `invoice.payment_failed` → sets `subscription_status = 'past_due'`
- `customer.subscription.updated` / `customer.subscription.deleted` → syncs status (`active`, `canceled`, `past_due`, etc.)

Note: Hitting `/billing/success` directly never activates a membership — it only re-reads `/api/auth/me`.

## Key Files Added / Updated
- **Backend**:
  - `server/env.ts` — typed env config & safe `APP_URL` resolution
  - `server/db.ts` — SQLite schema (`users`, `restaurants`, `deals`, `redemptions`, `stripe_events`) & idempotent Nepal catalog seed
  - `server/auth.ts` — bcryptjs hashing, HS256 JWT, Firebase ID token verification, `requireAuth` (`401`) & `requireRole` (`403`) middleware
  - `server/billing.ts` — server-side allowlisted Stripe Checkout, Customer Portal, signature-verified webhook handler with `stripe_events` deduplication
  - `server.ts` — Express server, Helmet/CORS/rate-limiting, raw-body webhook route before JSON parser, atomic `BEGIN IMMEDIATE` redemption transactions, REST routes
- **Frontend**:
  - `src/lib/api.ts` — typed API client with in-memory JWT storage (never `localStorage`)
  - `src/context/AuthContext.tsx` — unified Google + email/password auth, server profile sync, Stripe Checkout/Portal helpers
  - `src/components/Navbar.tsx`, `src/components/AuthModal.tsx`
  - `src/pages/ConsumerHome.tsx`, `src/pages/DealDetailPage.tsx`, `src/pages/HistoryPage.tsx`, `src/pages/PartnerPortal.tsx`, `src/pages/AdminPanel.tsx`, `src/pages/BillingResultPage.tsx`
  - `src/App.tsx`, `src/types.ts`, `src/lib/timeUtils.ts`
- **Rules & Config**:
  - `firestore.rules`, `.env.example`, `.gitignore`, `package.json`

## Verification Checklist
1. **Verify RBAC (`401` / `403`)**:
   - Unauthenticated `GET /api/partner/overview` and `GET /api/admin/overview` return `401`.
   - Sign up as a `consumer` and request `/api/partner/overview` or `/api/admin/overview` → returns `403`.
   - Sign up as a `partner`, create a restaurant, and confirm editing/verifying another partner's restaurant returns `403`.
2. **Verify Atomic Double-Scan Protection**:
   - With an active member, generate a 6-character code on `/deal/:dealId`.
   - Submit two simultaneous `POST /api/partner/redemptions/verify` requests with the same code:
     ```bash
     curl -X POST http://localhost:3000/api/partner/redemptions/verify \
       -H "Authorization: Bearer $PARTNER_TOKEN" -H "Content-Type: application/json" \
       -d '{"input":"ABC123","restaurantId":"rest_id"}' & \
     curl -X POST http://localhost:3000/api/partner/redemptions/verify \
       -H "Authorization: Bearer $PARTNER_TOKEN" -H "Content-Type: application/json" \
       -d '{"input":"ABC123","restaurantId":"rest_id"}' & wait
     ```
   - Exactly **one** returns `200 OK`; the second returns `409 Conflict` (`already redeemed`).
   - Generating a new code for the same deal during the cooldown window is blocked with `409`.
3. **Verify Stripe Test-Mode Subscription**:
   - With `stripe listen` running, click **Monthly Plan** or **Annual Plan** on `/` or `/deal/:dealId`.
   - Complete hosted Checkout using test card `4242 4242 4242 4242` (any future expiry/CVC).
   - Confirm `/billing/success` shows **Active** after the webhook arrives, and **Manage Billing** opens Stripe Customer Portal.
   - Navigating manually to `/billing/success` without paying leaves membership `inactive`.
4. **Verify Unconfigured Behavior**:
   - If Stripe env vars are omitted, `/api/billing/create-checkout-session` returns `503` with a clear configuration message while browsing, auth, partner, and admin features remain operational.
