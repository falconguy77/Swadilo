import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { config } from './server/env.ts';
import {
  db,
  generateQrToken,
  generateRedemptionCode,
  sanitizeUser,
  seedNepalCatalog,
  serializeDeal,
  serializeRedemption,
  serializeRestaurant,
  type DbDealRow,
  type DbRedemptionRow,
  type DbRestaurantRow,
  type DbUserRow,
} from './server/db.ts';
import {
  createUserId,
  hashPassword,
  issueSessionJwt,
  requireAuth,
  requireRole,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  createCheckoutSession,
  createPortalSession,
  getBillingConfigStatus,
  handleStripeWebhook,
} from './server/billing.ts';

const ALLOWED_CUISINES = [
  'Nepali',
  'Newari',
  'Thakali',
  'Momo & Tibetan',
  'Grill & Sekuwa',
  'Maithili & Indian',
  'Biryani & Tandoor',
  'Bakery & Cafe',
  'Italian',
  'Japanese',
  'Levantine',
  'Burgers',
  'Mexican',
  'Bakery & Brunch',
  'Bistro',
  'Thai',
] as const;

const ALLOWED_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const TIME_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const RegisterSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(100),
  // Strictly disallow 'admin' self-assignment
  role: z.enum(['consumer', 'partner']).default('consumer'),
});

const LoginSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(128),
});

const CreateRestaurantSchema = z.object({
  name: z.string().trim().min(2).max(100),
  cuisine: z.enum(ALLOWED_CUISINES),
  neighborhood: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(180),
  description: z.string().trim().min(10).max(500),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  imageUrl: z.string().trim().max(300).optional().default(''),
  accentTheme: z.string().trim().max(40).optional().default('emerald'),
  openDays: z.array(z.enum(ALLOWED_DAYS)).min(1).max(7).default(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']),
  openTime: z.string().regex(TIME_REGEX),
  closeTime: z.string().regex(TIME_REGEX),
});

const CreateDealSchema = z.object({
  restaurantId: z.string().regex(ID_REGEX),
  title: z.string().trim().min(3).max(100),
  shortLabel: z.string().trim().min(2).max(24),
  description: z.string().trim().min(10).max(500),
  exclusions: z.string().trim().min(3).max(400),
  allowedDays: z.array(z.enum(ALLOWED_DAYS)).min(1).max(7),
  validHoursStart: z.string().regex(TIME_REGEX),
  validHoursEnd: z.string().regex(TIME_REGEX),
  cooldownDays: z.number().int().min(1).max(365),
  isActive: z.boolean().optional().default(true),
});

const UpdateDealSchema = CreateDealSchema.omit({ restaurantId: true }).partial();

const CreateRedemptionSchema = z.object({
  dealId: z.string().regex(ID_REGEX),
});

const VerifyRedemptionSchema = z.object({
  input: z.string().trim().min(4).max(200),
  restaurantId: z.string().regex(ID_REGEX).optional(),
});

const ModerateRestaurantSchema = z.object({
  status: z.enum(['approved', 'rejected', 'pending']),
});

function formatDaysShort(days: string[]): string {
  if (days.length === 7) return 'Daily';
  return days.join(', ');
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function parseVerificationInput(raw: string): { code?: string; redemptionId?: string } {
  const trimmed = raw.trim();
  const qrMatch = trimmed.match(/^TABLEPASS:CODE:([A-Z0-9]{6}):ID:([a-zA-Z0-9_-]+)$/i);
  if (qrMatch) {
    return { code: qrMatch[1].toUpperCase(), redemptionId: qrMatch[2] };
  }
  const normalized = trimmed.replace(/[\s-]+/g, '').toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(normalized)) {
    return { code: normalized };
  }
  return {};
}

function buildSafeCorsOrigins(): Set<string> {
  const origins = new Set<string>([
    `http://localhost:${config.port}`,
    `http://127.0.0.1:${config.port}`,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  if (config.appUrl) {
    try {
      origins.add(new URL(config.appUrl).origin);
    } catch {
      // Skip malformed URL
    }
  }
  return origins;
}

const allowedOrigins = buildSafeCorsOrigins();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers (iframe-compatible for AI Studio preview, allows Google Auth popup & CARTO map tiles)
app.use(
  helmet({
    frameguard: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: config.isProduction && process.env.ALLOW_HTTP !== '1'
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'", 'https://apis.google.com'],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com'],
            imgSrc: ["'self'", 'data:', 'https://*.basemaps.cartocdn.com', 'https://*.tile.openstreetmap.org', 'https://*.googleusercontent.com'],
            connectSrc: [
              "'self'",
              'https://*.googleapis.com',
              'https://*.firebaseio.com',
              'https://*.firebaseapp.com',
              'https://identitytoolkit.googleapis.com',
              'https://securetoken.googleapis.com',
            ],
            frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com', 'https://checkout.stripe.com'],
          },
        }
      : false,
    hsts: config.isProduction && process.env.ALLOW_HTTP !== '1' ? { maxAge: 31536000, includeSubDomains: true } : false,
  })
);

// Strict CORS configuration (no wildcard '*' for authenticated APIs)
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // Same-origin or server-to-server (e.g., Stripe CLI)
      if (allowedOrigins.has(origin) || origin.endsWith('.run.app')) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Stripe-Signature'],
  })
);

// CRITICAL: Stripe Webhook MUST receive raw request body BEFORE express.json()
app.post(
  '/api/webhook/stripe',
  express.raw({ type: 'application/json', limit: '1mb' }),
  (req, res) => {
    void handleStripeWebhook(req, res);
  }
);

// Parse JSON safely for all remaining endpoints
app.use(express.json({ limit: '64kb' }));

// Rate Limiters
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again in 15 minutes.' },
});

const verifyLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many code verification attempts. Please wait a minute and try again.' },
});

const redeemLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many voucher requests. Please wait a moment.' },
});

// ============================================================================
// HEALTH & PUBLIC CONFIG
// ============================================================================
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', billing: getBillingConfigStatus() });
});

app.get('/api/billing/status', (_req: Request, res: Response) => {
  res.json(getBillingConfigStatus());
});

// ============================================================================
// AUTHENTICATION ROUTES
// ============================================================================
app.post('/api/auth/register', authLimiter, async (req: Request, res: Response) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration input.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const id = createUserId();
  const passwordHash = await hashPassword(parsed.data.password);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, role, subscription_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'inactive', ?, ?)`
  ).run(id, email, passwordHash, parsed.data.displayName, parsed.data.role, now, now);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as DbUserRow;
  const token = issueSessionJwt(user);
  res.status(201).json({ token, user: sanitizeUser(user) });
});

app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and password.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
    | DbUserRow
    | undefined;

  if (!user || !user.password_hash) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const ok = await verifyPassword(parsed.data.password, user.password_hash);
  if (!ok) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const token = issueSessionJwt(user);
  res.json({ token, user: sanitizeUser(user) });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    user: sanitizeUser(req.user!),
    billing: getBillingConfigStatus(),
  });
});

// ============================================================================
// PUBLIC CATALOG ROUTES (Approved Restaurants & Active Deals Only)
// ============================================================================
app.get('/api/restaurants', (_req: Request, res: Response) => {
  const rows = db
    .prepare("SELECT * FROM restaurants WHERE status = 'approved' ORDER BY name ASC")
    .all() as DbRestaurantRow[];
  res.json({ restaurants: rows.map(serializeRestaurant) });
});

app.get('/api/deals', (_req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT d.*, r.name AS restaurant_name, r.status AS restaurant_status
       FROM deals d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.is_active = 1 AND r.status = 'approved'
       ORDER BY r.name ASC`
    )
    .all() as Array<DbDealRow & { restaurant_name: string; restaurant_status: string }>;

  res.json({
    deals: rows.map((row) =>
      serializeDeal(row, row.restaurant_name, row.restaurant_status === 'approved')
    ),
  });
});

app.get('/api/deals/:dealId', (req: Request, res: Response) => {
  const dealId = String(req.params.dealId || '');
  if (!ID_REGEX.test(dealId)) {
    res.status(400).json({ error: 'Invalid deal ID.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT d.*, r.name AS restaurant_name, r.status AS restaurant_status
       FROM deals d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = ? AND d.is_active = 1 AND r.status = 'approved'`
    )
    .get(dealId) as (DbDealRow & { restaurant_name: string; restaurant_status: string }) | undefined;

  if (!row) {
    res.status(404).json({ error: 'Deal not found.' });
    return;
  }

  const restaurant = db
    .prepare('SELECT * FROM restaurants WHERE id = ?')
    .get(row.restaurant_id) as DbRestaurantRow;

  res.json({
    deal: serializeDeal(row, row.restaurant_name, row.restaurant_status === 'approved'),
    restaurant: serializeRestaurant(restaurant),
  });
});

// ============================================================================
// CONSUMER REDEMPTION & COOLDOWN ROUTES (Server-Side Atomic Enforcement)
// ============================================================================
const createRedemptionTx = db.transaction((userId: string, dealId: string) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUserRow | undefined;
  if (!user) return { ok: false as const, status: 401, error: 'User not found.' };

  if (user.subscription_status !== 'active') {
    return {
      ok: false as const,
      status: 403,
      error: 'An active TablePass subscription is required to redeem deals.',
    };
  }

  const deal = db
    .prepare(
      `SELECT d.*, r.name AS restaurant_name, r.status AS restaurant_status
       FROM deals d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = ?`
    )
    .get(dealId) as (DbDealRow & { restaurant_name: string; restaurant_status: string }) | undefined;

  if (!deal || deal.is_active !== 1 || deal.restaurant_status !== 'approved') {
    return { ok: false as const, status: 404, error: 'This deal is not currently available.' };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Check active cooldown window based on last REDEEMED voucher
  const lastRedeemed = db
    .prepare(
      `SELECT redeemed_at, cooldown_days
       FROM redemptions
       WHERE user_id = ? AND deal_id = ? AND status = 'redeemed' AND redeemed_at IS NOT NULL
       ORDER BY redeemed_at DESC
       LIMIT 1`
    )
    .get(userId, dealId) as { redeemed_at: string; cooldown_days: number } | undefined;

  if (lastRedeemed) {
    const nextEligibleMs =
      Date.parse(lastRedeemed.redeemed_at) + lastRedeemed.cooldown_days * 24 * 60 * 60 * 1000;
    if (nextEligibleMs > nowMs) {
      return {
        ok: false as const,
        status: 409,
        error: `Cooldown active. You can redeem this deal again on ${new Date(
          nextEligibleMs
        ).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.`,
      };
    }
  }

  // Expire any stale pending vouchers for this user+deal
  db.prepare(
    `UPDATE redemptions
     SET status = 'expired'
     WHERE user_id = ? AND deal_id = ? AND status = 'pending' AND expires_at <= ?`
  ).run(userId, dealId, nowIso);

  // Reuse an active pending voucher if one already exists
  const existingPending = db
    .prepare(
      `SELECT * FROM redemptions
       WHERE user_id = ? AND deal_id = ? AND status = 'pending' AND expires_at > ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(userId, dealId, nowIso) as DbRedemptionRow | undefined;

  if (existingPending) {
    return { ok: true as const, redemption: serializeRedemption(existingPending) };
  }

  const id = makeId('rdm');
  const code = generateRedemptionCode();
  const qrToken = generateQrToken(code, id);
  const expiresAt = new Date(nowMs + 15 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO redemptions (
      id, user_id, user_display_name, deal_id, deal_title, restaurant_id, restaurant_name,
      code, qr_token, status, cooldown_days, created_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
  ).run(
    id,
    user.id,
    user.display_name,
    deal.id,
    deal.title,
    deal.restaurant_id,
    deal.restaurant_name,
    code,
    qrToken,
    deal.cooldown_days,
    nowIso,
    expiresAt
  );

  const created = db.prepare('SELECT * FROM redemptions WHERE id = ?').get(id) as DbRedemptionRow;
  return { ok: true as const, redemption: serializeRedemption(created) };
});

app.post(
  '/api/redemptions',
  requireAuth,
  redeemLimiter,
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = CreateRedemptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid deal ID.' });
      return;
    }

    const result = createRedemptionTx.immediate(req.user!.id, parsed.data.dealId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ redemption: result.redemption });
  }
);

app.get('/api/me/redemptions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM redemptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(req.user!.id) as DbRedemptionRow[];

  const cooldowns = computeUserCooldowns(req.user!.id);
  res.json({
    redemptions: rows.map(serializeRedemption),
    cooldowns,
  });
});

function computeUserCooldowns(userId: string) {
  const rows = db
    .prepare(
      `SELECT deal_id, restaurant_id, redeemed_at, cooldown_days, id
       FROM redemptions
       WHERE user_id = ? AND status = 'redeemed' AND redeemed_at IS NOT NULL
       ORDER BY redeemed_at DESC`
    )
    .all(userId) as Array<{
    deal_id: string;
    restaurant_id: string;
    redeemed_at: string;
    cooldown_days: number;
    id: string;
  }>;

  const map = new Map<string, {
    dealId: string;
    restaurantId: string;
    lastRedemptionId: string;
    lastRedeemedAt: string;
    cooldownDays: number;
    nextEligibleAt: string;
  }>();

  for (const row of rows) {
    if (map.has(row.deal_id)) continue;
    const nextMs = Date.parse(row.redeemed_at) + row.cooldown_days * 24 * 60 * 60 * 1000;
    map.set(row.deal_id, {
      dealId: row.deal_id,
      restaurantId: row.restaurant_id,
      lastRedemptionId: row.id,
      lastRedeemedAt: row.redeemed_at,
      cooldownDays: row.cooldown_days,
      nextEligibleAt: new Date(nextMs).toISOString(),
    });
  }
  return Array.from(map.values());
}

// ============================================================================
// STRIPE BILLING ROUTES
// ============================================================================
app.post('/api/billing/create-checkout-session', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  void createCheckoutSession(req, res);
});

app.post('/api/billing/create-portal-session', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  void createPortalSession(req, res);
});

// ============================================================================
// PARTNER PORTAL ROUTES (401 if unauthenticated, 403 if wrong role or non-owner)
// ============================================================================
app.get(
  '/api/partner/overview',
  requireAuth,
  requireRole('partner', 'admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const isAdmin = req.user!.role === 'admin';
    const restaurants = (
      isAdmin
        ? db.prepare('SELECT * FROM restaurants ORDER BY name ASC').all()
        : db
            .prepare('SELECT * FROM restaurants WHERE owner_user_id = ? ORDER BY name ASC')
            .all(req.user!.id)
    ) as DbRestaurantRow[];

    const restIds = restaurants.map((r) => r.id);
    let deals: Array<DbDealRow & { restaurant_name: string; restaurant_status: string }> = [];
    let redemptions: DbRedemptionRow[] = [];

    if (restIds.length > 0) {
      const placeholders = restIds.map(() => '?').join(',');
      deals = db
        .prepare(
          `SELECT d.*, r.name AS restaurant_name, r.status AS restaurant_status
           FROM deals d
           JOIN restaurants r ON r.id = d.restaurant_id
           WHERE d.restaurant_id IN (${placeholders})
           ORDER BY d.created_at DESC`
        )
        .all(...restIds) as Array<DbDealRow & { restaurant_name: string; restaurant_status: string }>;

      redemptions = db
        .prepare(
          `SELECT * FROM redemptions
           WHERE restaurant_id IN (${placeholders})
           ORDER BY created_at DESC
           LIMIT 200`
        )
        .all(...restIds) as DbRedemptionRow[];
    }

    res.json({
      restaurants: restaurants.map(serializeRestaurant),
      deals: deals.map((d) => serializeDeal(d, d.restaurant_name, d.restaurant_status === 'approved')),
      redemptions: redemptions.map(serializeRedemption),
    });
  }
);

app.post(
  '/api/partner/restaurants',
  requireAuth,
  requireRole('partner', 'admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = CreateRestaurantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid restaurant input.' });
      return;
    }

    const id = makeId('rest');
    const now = new Date().toISOString();
    const openingHours = `${formatDaysShort(parsed.data.openDays)} ${parsed.data.openTime}-${parsed.data.closeTime}`;
    // Non-admins always submit as 'pending'
    const status = req.user!.role === 'admin' ? 'approved' : 'pending';

    db.prepare(
      `INSERT INTO restaurants (
        id, owner_user_id, name, cuisine, neighborhood, lat, lng, address, description,
        image_url, accent_theme, open_days, open_time, close_time, opening_hours, status,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user!.id,
      parsed.data.name,
      parsed.data.cuisine,
      parsed.data.neighborhood,
      parsed.data.lat,
      parsed.data.lng,
      parsed.data.address,
      parsed.data.description,
      parsed.data.imageUrl,
      parsed.data.accentTheme,
      JSON.stringify(parsed.data.openDays),
      parsed.data.openTime,
      parsed.data.closeTime,
      openingHours,
      status,
      now,
      now
    );

    const row = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(id) as DbRestaurantRow;
    res.status(201).json({ restaurant: serializeRestaurant(row) });
  }
);

app.post(
  '/api/partner/deals',
  requireAuth,
  requireRole('partner', 'admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = CreateDealSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid deal input.' });
      return;
    }

    const rest = db
      .prepare('SELECT * FROM restaurants WHERE id = ?')
      .get(parsed.data.restaurantId) as DbRestaurantRow | undefined;

    if (!rest) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && rest.owner_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden. You can only manage deals for your own restaurant.' });
      return;
    }

    const id = makeId('deal');
    const now = new Date().toISOString();
    const validDaysHours = `${formatDaysShort(parsed.data.allowedDays)} ${parsed.data.validHoursStart}-${parsed.data.validHoursEnd}`;

    db.prepare(
      `INSERT INTO deals (
        id, restaurant_id, owner_user_id, title, short_label, description, exclusions,
        allowed_days, valid_hours_start, valid_hours_end, valid_days_hours, cooldown_days,
        is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      rest.id,
      rest.owner_user_id,
      parsed.data.title,
      parsed.data.shortLabel,
      parsed.data.description,
      parsed.data.exclusions,
      JSON.stringify(parsed.data.allowedDays),
      parsed.data.validHoursStart,
      parsed.data.validHoursEnd,
      validDaysHours,
      parsed.data.cooldownDays,
      parsed.data.isActive ? 1 : 0,
      now,
      now
    );

    const row = db.prepare('SELECT * FROM deals WHERE id = ?').get(id) as DbDealRow;
    res.status(201).json({
      deal: serializeDeal(row, rest.name, rest.status === 'approved'),
    });
  }
);

app.patch(
  '/api/partner/deals/:dealId',
  requireAuth,
  requireRole('partner', 'admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const dealId = String(req.params.dealId || '');
    if (!ID_REGEX.test(dealId)) {
      res.status(400).json({ error: 'Invalid deal ID.' });
      return;
    }

    const parsed = UpdateDealSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid deal update.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM deals WHERE id = ?').get(dealId) as
      | DbDealRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Deal not found.' });
      return;
    }

    const rest = db
      .prepare('SELECT * FROM restaurants WHERE id = ?')
      .get(existing.restaurant_id) as DbRestaurantRow;
    if (req.user!.role !== 'admin' && rest.owner_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden. You can only edit deals for your own restaurant.' });
      return;
    }

    const nextDays = parsed.data.allowedDays ?? (JSON.parse(existing.allowed_days) as string[]);
    const nextStart = parsed.data.validHoursStart ?? existing.valid_hours_start;
    const nextEnd = parsed.data.validHoursEnd ?? existing.valid_hours_end;
    const validDaysHours = `${formatDaysShort(nextDays)} ${nextStart}-${nextEnd}`;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE deals SET
        title = ?,
        short_label = ?,
        description = ?,
        exclusions = ?,
        allowed_days = ?,
        valid_hours_start = ?,
        valid_hours_end = ?,
        valid_days_hours = ?,
        cooldown_days = ?,
        is_active = ?,
        updated_at = ?
       WHERE id = ?`
    ).run(
      parsed.data.title ?? existing.title,
      parsed.data.shortLabel ?? existing.short_label,
      parsed.data.description ?? existing.description,
      parsed.data.exclusions ?? existing.exclusions,
      JSON.stringify(nextDays),
      nextStart,
      nextEnd,
      validDaysHours,
      parsed.data.cooldownDays ?? existing.cooldown_days,
      parsed.data.isActive !== undefined ? (parsed.data.isActive ? 1 : 0) : existing.is_active,
      now,
      dealId
    );

    const updated = db.prepare('SELECT * FROM deals WHERE id = ?').get(dealId) as DbDealRow;
    res.json({
      deal: serializeDeal(updated, rest.name, rest.status === 'approved'),
    });
  }
);

app.delete(
  '/api/partner/deals/:dealId',
  requireAuth,
  requireRole('partner', 'admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const dealId = String(req.params.dealId || '');
    if (!ID_REGEX.test(dealId)) {
      res.status(400).json({ error: 'Invalid deal ID.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM deals WHERE id = ?').get(dealId) as
      | DbDealRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Deal not found.' });
      return;
    }

    const rest = db
      .prepare('SELECT * FROM restaurants WHERE id = ?')
      .get(existing.restaurant_id) as DbRestaurantRow;
    if (req.user!.role !== 'admin' && rest.owner_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden. You can only delete deals for your own restaurant.' });
      return;
    }

    const hasRedemptions = db
      .prepare('SELECT COUNT(*) as cnt FROM redemptions WHERE deal_id = ?')
      .get(dealId) as { cnt: number };

    if (hasRedemptions.cnt > 0) {
      // Preserve redemption audit trail by pausing instead of hard deleting
      db.prepare('UPDATE deals SET is_active = 0, updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        dealId
      );
      res.json({ deleted: false, paused: true, message: 'Deal paused to preserve redemption history.' });
      return;
    }

    db.prepare('DELETE FROM deals WHERE id = ?').run(dealId);
    res.json({ deleted: true });
  }
);

// ATOMIC TRANSACTION-SAFE REDEMPTION VERIFICATION (BEGIN IMMEDIATE prevents double-scans!)
const verifyRedemptionAtomicTx = db.transaction(
  (actor: DbUserRow, rawInput: string, scopedRestaurantId?: string) => {
    const parsed = parseVerificationInput(rawInput);
    if (!parsed.code && !parsed.redemptionId) {
      return {
        ok: false as const,
        status: 400,
        error: 'Enter a valid 6-character code or full QR payload.',
      };
    }

    let voucher: DbRedemptionRow | undefined;
    if (parsed.redemptionId) {
      voucher = db
        .prepare('SELECT * FROM redemptions WHERE id = ?')
        .get(parsed.redemptionId) as DbRedemptionRow | undefined;
    } else if (parsed.code) {
      if (scopedRestaurantId) {
        voucher = db
          .prepare(
            'SELECT * FROM redemptions WHERE code = ? AND restaurant_id = ? ORDER BY created_at DESC LIMIT 1'
          )
          .get(parsed.code, scopedRestaurantId) as DbRedemptionRow | undefined;
      }
      if (!voucher) {
        voucher = db
          .prepare('SELECT * FROM redemptions WHERE code = ? ORDER BY created_at DESC LIMIT 1')
          .get(parsed.code) as DbRedemptionRow | undefined;
      }
    }

    // (a) Exists and belongs to the partner's restaurant
    if (!voucher) {
      return { ok: false as const, status: 404, error: 'Voucher code not found.' };
    }

    const restaurant = db
      .prepare('SELECT * FROM restaurants WHERE id = ?')
      .get(voucher.restaurant_id) as DbRestaurantRow | undefined;
    if (!restaurant) {
      return { ok: false as const, status: 404, error: 'Associated restaurant not found.' };
    }

    if (actor.role !== 'admin' && restaurant.owner_user_id !== actor.id) {
      return {
        ok: false as const,
        status: 403,
        error: 'Forbidden. This voucher belongs to another restaurant.',
      };
    }

    if (scopedRestaurantId && voucher.restaurant_id !== scopedRestaurantId) {
      return {
        ok: false as const,
        status: 409,
        error: `This voucher is for "${voucher.restaurant_name}", not the currently selected venue.`,
      };
    }

    // (b) Not already redeemed or expired
    if (voucher.status === 'redeemed') {
      return {
        ok: false as const,
        status: 409,
        error: `Already redeemed at ${voucher.redeemed_at}. Double redemption blocked.`,
      };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (voucher.status === 'expired' || Date.parse(voucher.expires_at) <= nowMs) {
      db.prepare("UPDATE redemptions SET status = 'expired' WHERE id = ?").run(voucher.id);
      return {
        ok: false as const,
        status: 409,
        error: 'This voucher has expired. Ask the diner to generate a fresh code.',
      };
    }

    // (c) Customer has an active subscription (verified strictly on server DB!)
    const customer = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(voucher.user_id) as DbUserRow | undefined;
    if (!customer || customer.subscription_status !== 'active') {
      return {
        ok: false as const,
        status: 403,
        error: 'Diner does not have an active TablePass subscription.',
      };
    }

    // (d) Customer is NOT inside the deal's cooldown_days window
    const deal = db
      .prepare('SELECT * FROM deals WHERE id = ?')
      .get(voucher.deal_id) as DbDealRow | undefined;
    const cooldownDays = deal?.cooldown_days ?? voucher.cooldown_days;

    const priorRedeemed = db
      .prepare(
        `SELECT redeemed_at, cooldown_days
         FROM redemptions
         WHERE user_id = ? AND deal_id = ? AND status = 'redeemed' AND redeemed_at IS NOT NULL
         ORDER BY redeemed_at DESC
         LIMIT 1`
      )
      .get(voucher.user_id, voucher.deal_id) as
      | { redeemed_at: string; cooldown_days: number }
      | undefined;

    if (priorRedeemed) {
      const nextEligibleMs =
        Date.parse(priorRedeemed.redeemed_at) +
        Math.max(priorRedeemed.cooldown_days, cooldownDays) * 24 * 60 * 60 * 1000;
      if (nextEligibleMs > nowMs) {
        return {
          ok: false as const,
          status: 409,
          error: `Customer is still inside cooldown until ${new Date(
            nextEligibleMs
          ).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.`,
        };
      }
    }

    // Atomic conditional transition: guarantees single winner even under concurrent load
    const updateInfo = db
      .prepare(
        `UPDATE redemptions
         SET status = 'redeemed', redeemed_at = ?, verified_by = ?
         WHERE id = ? AND status = 'pending'`
      )
      .run(nowIso, actor.id, voucher.id);

    if (updateInfo.changes !== 1) {
      return {
        ok: false as const,
        status: 409,
        error: 'Voucher was already redeemed by another request.',
      };
    }

    const updated = db
      .prepare('SELECT * FROM redemptions WHERE id = ?')
      .get(voucher.id) as DbRedemptionRow;

    return {
      ok: true as const,
      redemption: serializeRedemption(updated),
      cooldownDays,
    };
  }
);

app.post(
  '/api/partner/redemptions/verify',
  requireAuth,
  requireRole('partner', 'admin'),
  verifyLimiter,
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = VerifyRedemptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid 6-character code or QR payload.' });
      return;
    }

    const result = verifyRedemptionAtomicTx.immediate(
      req.user!,
      parsed.data.input,
      parsed.data.restaurantId
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({
      redemption: result.redemption,
      cooldownDays: result.cooldownDays,
    });
  }
);

// ============================================================================
// ADMIN ROUTES (Strictly 401 if unauthenticated, 403 if not admin)
// ============================================================================
app.get(
  '/api/admin/overview',
  requireAuth,
  requireRole('admin'),
  (_req: AuthenticatedRequest, res: Response) => {
    const restaurants = db
      .prepare("SELECT * FROM restaurants ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, name ASC")
      .all() as DbRestaurantRow[];

    const users = db
      .prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 200')
      .all() as DbUserRow[];

    const redemptions = db
      .prepare('SELECT * FROM redemptions ORDER BY created_at DESC LIMIT 200')
      .all() as DbRedemptionRow[];

    res.json({
      restaurants: restaurants.map(serializeRestaurant),
      users: users.map(sanitizeUser),
      redemptions: redemptions.map(serializeRedemption),
    });
  }
);

app.patch(
  '/api/admin/restaurants/:restaurantId/status',
  requireAuth,
  requireRole('admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const restaurantId = String(req.params.restaurantId || '');
    if (!ID_REGEX.test(restaurantId)) {
      res.status(400).json({ error: 'Invalid restaurant ID.' });
      return;
    }

    const parsed = ModerateRestaurantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status. Use pending, approved, or rejected.' });
      return;
    }

    const existing = db
      .prepare('SELECT * FROM restaurants WHERE id = ?')
      .get(restaurantId) as DbRestaurantRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }

    db.prepare('UPDATE restaurants SET status = ?, updated_at = ? WHERE id = ?').run(
      parsed.data.status,
      new Date().toISOString(),
      restaurantId
    );

    const updated = db
      .prepare('SELECT * FROM restaurants WHERE id = ?')
      .get(restaurantId) as DbRestaurantRow;
    res.json({ restaurant: serializeRestaurant(updated) });
  }
);

app.post(
  '/api/admin/seed',
  requireAuth,
  requireRole('admin'),
  (req: AuthenticatedRequest, res: Response) => {
    const result = seedNepalCatalog(req.user!.id);
    res.json(result);
  }
);

// Catch-all JSON 404 for unknown /api routes
app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC FRONTEND
// ============================================================================
async function startServer() {
  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`TablePass server listening on http://localhost:${config.port}`);
  });
}

void startServer();
