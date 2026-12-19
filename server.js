// server.ts
import crypto4 from "crypto";
import fs3 from "fs";
import path3 from "path";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { z as z2 } from "zod";

// server/env.ts
import crypto from "crypto";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
dotenv.config();
var firebaseProjectId = process.env.FIREBASE_PROJECT_ID || "";
try {
  const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    if (parsed.projectId && parsed.projectId !== "remixed-project-id") {
      firebaseProjectId = parsed.projectId;
    }
  }
} catch {
}
var rawPort = Number.parseInt(process.env.PORT || "3000", 10);
var config = {
  port: Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3e3,
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction: process.env.NODE_ENV === "production",
  appUrl: (process.env.APP_URL || "").replace(/\/+$/, ""),
  sqlitePath: process.env.SQLITE_DB_PATH || process.env.DATABASE_URL || "./data/tablepass.sqlite",
  // Server-side JWT signing secret with cryptographic ephemeral fallback when unset in dev/preview
  jwtSecret: process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16 ? process.env.JWT_SECRET.trim() : crypto.randomBytes(32).toString("hex"),
  adminEmail: (process.env.ADMIN_EMAIL || "falcon.guy.77@gmail.com").trim().toLowerCase(),
  firebaseProjectId,
  stripeSecretKey: (process.env.STRIPE_SECRET_KEY || "").trim(),
  stripeWebhookSecret: (process.env.STRIPE_WEBHOOK_SECRET || "").trim(),
  stripePriceIdMonthly: (process.env.STRIPE_PRICE_ID_MONTHLY || "").trim(),
  stripePriceIdAnnual: (process.env.STRIPE_PRICE_ID_ANNUAL || "").trim()
};
function isStripeConfigured() {
  return Boolean(
    config.stripeSecretKey && (config.stripePriceIdMonthly || config.stripePriceIdAnnual)
  );
}
function resolveSafeAppUrl(req) {
  if (config.appUrl && /^https?:\/\//i.test(config.appUrl)) {
    return config.appUrl;
  }
  const protoHeader = req.get("x-forwarded-proto");
  const protocol = protoHeader ? protoHeader.split(",")[0].trim() : req.protocol || "http";
  const host = req.get("x-forwarded-host") || req.get("host") || `localhost:${config.port}`;
  return `${protocol}://${host}`.replace(/\/+$/, "");
}

// server/db.ts
import crypto2 from "crypto";
import fs2 from "fs";
import path2 from "path";
import Database from "better-sqlite3";
function resolveSqlitePath(rawPath) {
  const cleaned = rawPath.startsWith("file:") ? rawPath.slice("file:".length) : rawPath;
  const resolved = path2.resolve(process.cwd(), cleaned);
  const dir = path2.dirname(resolved);
  if (!fs2.existsSync(dir)) {
    fs2.mkdirSync(dir, { recursive: true });
  }
  return resolved;
}
var dbPath = resolveSqlitePath(config.sqlitePath);
var db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("busy_timeout = 5000");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'consumer' CHECK (role IN ('consumer', 'partner', 'admin')),
    stripe_customer_id TEXT UNIQUE,
    subscription_status TEXT NOT NULL DEFAULT 'inactive',
    subscription_current_period_end TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    neighborhood TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    address TEXT NOT NULL,
    description TEXT NOT NULL,
    image_url TEXT NOT NULL DEFAULT '',
    accent_theme TEXT NOT NULL DEFAULT 'emerald',
    open_days TEXT NOT NULL,
    open_time TEXT NOT NULL,
    close_time TEXT NOT NULL,
    opening_hours TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS deals (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL,
    owner_user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    short_label TEXT NOT NULL,
    description TEXT NOT NULL,
    exclusions TEXT NOT NULL,
    allowed_days TEXT NOT NULL,
    valid_hours_start TEXT NOT NULL,
    valid_hours_end TEXT NOT NULL,
    valid_days_hours TEXT NOT NULL,
    cooldown_days INTEGER NOT NULL DEFAULT 90,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS redemptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user_display_name TEXT NOT NULL,
    deal_id TEXT NOT NULL,
    deal_title TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    restaurant_name TEXT NOT NULL,
    code TEXT NOT NULL,
    qr_token TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'redeemed', 'expired')),
    cooldown_days INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    redeemed_at TEXT,
    expires_at TEXT NOT NULL,
    verified_by TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    FOREIGN KEY (deal_id) REFERENCES deals(id) ON DELETE RESTRICT,
    FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS stripe_events (
    event_id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    processed_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_restaurants_owner ON restaurants(owner_user_id);
  CREATE INDEX IF NOT EXISTS idx_restaurants_status ON restaurants(status);
  CREATE INDEX IF NOT EXISTS idx_deals_restaurant ON deals(restaurant_id);
  CREATE INDEX IF NOT EXISTS idx_deals_owner ON deals(owner_user_id);
  CREATE INDEX IF NOT EXISTS idx_redemptions_user ON redemptions(user_id);
  CREATE INDEX IF NOT EXISTS idx_redemptions_restaurant ON redemptions(restaurant_id);
  CREATE INDEX IF NOT EXISTS idx_redemptions_code ON redemptions(code);
  CREATE INDEX IF NOT EXISTS idx_redemptions_user_deal_status ON redemptions(user_id, deal_id, status);
`);
function sanitizeUser(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    hasStripeCustomer: Boolean(row.stripe_customer_id),
    subscriptionStatus: row.subscription_status,
    subscriptionCurrentPeriodEnd: row.subscription_current_period_end,
    membershipActive: row.subscription_status === "active",
    createdAt: row.created_at
  };
}
function serializeRestaurant(row) {
  let openDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  try {
    openDays = JSON.parse(row.open_days);
  } catch {
  }
  return {
    id: row.id,
    ownerId: row.owner_user_id,
    name: row.name,
    cuisine: row.cuisine,
    neighborhood: row.neighborhood,
    lat: row.lat,
    lng: row.lng,
    address: row.address,
    description: row.description,
    imageUrl: row.image_url,
    accentTheme: row.accent_theme,
    openDays,
    openTime: row.open_time,
    closeTime: row.close_time,
    openingHours: row.opening_hours,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
function serializeDeal(row, restaurantName, restaurantApproved) {
  let allowedDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  try {
    allowedDays = JSON.parse(row.allowed_days);
  } catch {
  }
  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    ownerId: row.owner_user_id,
    restaurantName,
    title: row.title,
    shortLabel: row.short_label,
    description: row.description,
    exclusions: row.exclusions,
    allowedDays,
    validHoursStart: row.valid_hours_start,
    validHoursEnd: row.valid_hours_end,
    validDaysHours: row.valid_days_hours,
    cooldownDays: row.cooldown_days,
    isActive: row.is_active === 1,
    restaurantApproved,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
function serializeRedemption(row) {
  return {
    id: row.id,
    userId: row.user_id,
    userDisplayName: row.user_display_name,
    dealId: row.deal_id,
    dealTitle: row.deal_title,
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurant_name,
    code: row.code,
    qrToken: row.qr_token,
    status: row.status,
    cooldownDays: row.cooldown_days,
    createdAt: row.created_at,
    redeemedAt: row.redeemed_at,
    expiresAt: row.expires_at,
    verifiedBy: row.verified_by
  };
}
function generateRedemptionCode() {
  const charset = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto2.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += charset[bytes[i] % charset.length];
  }
  return code;
}
function generateQrToken(code, id) {
  return `TABLEPASS:CODE:${code}:ID:${id}`;
}
var NEPAL_SEED_DATA = [
  {
    id: "demo-rest-1",
    name: "Honacha Newari Kitchen",
    cuisine: "Newari",
    neighborhood: "Patan, Kathmandu",
    address: "Mangal Bazaar Courtyard, Lalitpur, Kathmandu Valley, Nepal",
    description: "Heritage brick-courtyard kitchen serving authentic Newari samay baji sets with smoked buffalo choila, crispy lentil bara, roasted black soybeans, and homemade achar.",
    lat: 27.6728,
    lng: 85.3253,
    imageUrl: "/src/assets/images/nepali_newari_khaja_1797693063202.jpg",
    accentTheme: "amber",
    openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    openTime: "11:00",
    closeTime: "22:00",
    status: "approved",
    deal: {
      id: "demo-deal-1",
      title: "2-for-1 Newari Khaja Sets",
      shortLabel: "2-for-1 Khaja",
      description: "Order any full Samay Baji or Mixed Newari Khaja platter (buff, chicken, or veg) and receive a second khaja set of equal or lesser value free.",
      exclusions: "Dine-in only. Aila and Chhyang house beverages billed separately. One voucher per table.",
      allowedDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      validHoursStart: "11:30",
      validHoursEnd: "21:30",
      cooldownDays: 90
    }
  },
  {
    id: "demo-rest-2",
    name: "Jhol Momo House",
    cuisine: "Momo & Tibetan",
    neighborhood: "Jhamsikhel, Kathmandu",
    address: "Jhamsikhel Road, Near Sanepa Chowk, Kathmandu, Nepal",
    description: "Beloved valley momo counter known for hand-pleated buff, chicken, and paneer dumplings steeped in rich roasted sesame, timur pepper, and charred tomato jhol broth.",
    lat: 27.6798,
    lng: 85.3135,
    imageUrl: "/src/assets/images/nepali_jhol_momo_1797693062970.jpg",
    accentTheme: "rose",
    openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    openTime: "11:00",
    closeTime: "21:30",
    status: "approved",
    deal: {
      id: "demo-deal-2",
      title: "2-for-1 Steamed Jhol Momo Platters",
      shortLabel: "2-for-1 Momo",
      description: "Purchase any full plate of Chicken, Buff, or Veg Jhol Momo and enjoy a second steaming platter in our signature sesame-timur broth free.",
      exclusions: "Dine-in only. Excludes fried or C-momo upgrades and cold drinks. Not valid during major festival holidays.",
      allowedDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      validHoursStart: "11:30",
      validHoursEnd: "21:00",
      cooldownDays: 30
    }
  },
  {
    id: "demo-rest-3",
    name: "Mustang Thakali Chulo",
    cuisine: "Thakali",
    neighborhood: "Thamel, Kathmandu",
    address: "Chaksibari Marg, Thamel, Kathmandu 44600, Nepal",
    description: "Warm timber dining room preparing traditional brass-plate Thakali dal bhat with organic Mustang black lentils, jimbu-tempered ghee, seasonal saag, and slow-cooked chicken or mutton curry.",
    lat: 27.7154,
    lng: 85.3123,
    imageUrl: "/src/assets/images/nepali_thakali_thali_1797693064833.jpg",
    accentTheme: "ochre",
    openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    openTime: "10:30",
    closeTime: "22:30",
    status: "approved",
    deal: {
      id: "demo-deal-3",
      title: "2-for-1 Traditional Thakali Sets",
      shortLabel: "2-for-1 Thakali",
      description: "Order any Classic Chicken, Veg, or Fish Thakali Khana Set served on brassware with unlimited dal and saag refills, and get a second set complimentary.",
      exclusions: "Dine-in only. Local mutton upgrade incurs a small surcharge. Show voucher before ordering.",
      allowedDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      validHoursStart: "11:00",
      validHoursEnd: "22:00",
      cooldownDays: 60
    }
  },
  {
    id: "demo-rest-4",
    name: "Fewa Lakeside Grill",
    cuisine: "Grill & Sekuwa",
    neighborhood: "Lakeside, Pokhara",
    address: "Baidam Marg, Lakeside Ward 6, Pokhara 33700, Nepal",
    description: "Open-air lakeside terrace overlooking Fewa Lake and the Annapurna range, grilling whole herb-crusted Himalayan trout and smoky charcoal chicken and pork sekuwa over live coals.",
    lat: 28.2096,
    lng: 83.9595,
    imageUrl: "/src/assets/images/nepali_sekuwa_trout_1797693063530.jpg",
    accentTheme: "emerald",
    openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    openTime: "12:00",
    closeTime: "23:00",
    status: "approved",
    deal: {
      id: "demo-deal-4",
      title: "2-for-1 Lakeside Trout & Sekuwa",
      shortLabel: "2-for-1 Grill",
      description: "Order any whole grilled Himalayan Rainbow Trout or full Charcoal Sekuwa platter and receive a second main dish of equal or lesser value free.",
      exclusions: "Dine-in terrace seating only. Beverages, live-music cover charges, and sides excluded.",
      allowedDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      validHoursStart: "12:30",
      validHoursEnd: "22:30",
      cooldownDays: 90
    }
  },
  {
    id: "demo-rest-5",
    name: "Annapurna Hearth & Bakery",
    cuisine: "Bakery & Cafe",
    neighborhood: "Damside, Pokhara",
    address: "Pardi Road, Damside, Pokhara 33700, Nepal",
    description: "Sunlit morning cafe with mountain-view balconies serving crisp golden Sel Roti, clay-cup spiced masala chiya, Himalayan wild-honey toast, and freshly roasted Ilam & Gulmi coffee.",
    lat: 28.198,
    lng: 83.9635,
    imageUrl: "/src/assets/images/nepali_brunch_chiya_1797693062853.jpg",
    accentTheme: "sage",
    openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    openTime: "07:00",
    closeTime: "19:00",
    status: "approved",
    deal: {
      id: "demo-deal-5",
      title: "2-for-1 Himalayan Breakfast Plates",
      shortLabel: "2-for-1 Brunch",
      description: "Enjoy two signature breakfast plates \u2014 choose from Sel Roti & Tarkari, Yak-Cheese Sourdough Toast, or Mountain Granola Bowls \u2014 for the price of one.",
      exclusions: "Valid for dine-in morning and afternoon service. Specialty pour-overs and take-home loaves excluded.",
      allowedDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      validHoursStart: "07:30",
      validHoursEnd: "18:00",
      cooldownDays: 45
    }
  },
  {
    id: "demo-rest-6",
    name: "Purbeli Handi & Tandoor",
    cuisine: "Biryani & Tandoor",
    neighborhood: "Main Road, Biratnagar",
    address: "Hospital Chowk, Main Road, Biratnagar 56613, Nepal",
    description: "Eastern Terai kitchen specializing in slow-sealed terracotta mutton and chicken handi biryani layered with saffron basmati, caramelized onions, and charcoal-fired tandoori kebabs.",
    lat: 26.4551,
    lng: 87.2718,
    imageUrl: "/src/assets/images/nepali_handi_biryani_1797693065732.jpg",
    accentTheme: "amber",
    openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    openTime: "11:30",
    closeTime: "22:30",
    status: "approved",
    deal: {
      id: "demo-deal-6",
      title: "2-for-1 Handi Biryani Mains",
      shortLabel: "2-for-1 Biryani",
      description: "Order any regular Chicken, Mutton, or Paneer Terracotta Handi Biryani (served with cooling cucumber raita and mirchi salan) and get a second handi free.",
      exclusions: "Dine-in only. Family-size matkas, lassi, and tandoori breads billed separately.",
      allowedDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      validHoursStart: "12:00",
      validHoursEnd: "22:00",
      cooldownDays: 60
    }
  },
  {
    id: "demo-rest-7",
    name: "Koshi Mithila Rasoi",
    cuisine: "Maithili & Indian",
    neighborhood: "Traffic Chowk, Biratnagar",
    address: "Traffic Chowk, Koshi Highway, Biratnagar 56613, Nepal",
    description: "Vibrant regional dining hall celebrating Terai and Mithila culinary traditions with crispy Taruwa fritters, slow-simmered Dal Tadka, smoked baingan bharta, and festive thali platters.",
    lat: 26.4622,
    lng: 87.2775,
    imageUrl: "",
    accentTheme: "indigo",
    openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    openTime: "11:00",
    closeTime: "22:00",
    status: "approved",
    deal: {
      id: "demo-deal-7",
      title: "2-for-1 Mithila Special Thalis",
      shortLabel: "2-for-1 Thali",
      description: "Order any Royal Veg Mithila Thali or Homestyle Fish Curry Thali and enjoy a second complete thali complimentary.",
      exclusions: "Dine-in only. Sweets counter items and packaged mango pickles excluded. Once every 60 days per member.",
      allowedDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      validHoursStart: "11:30",
      validHoursEnd: "21:30",
      cooldownDays: 60
    }
  },
  {
    id: "demo-rest-8",
    name: "Boudha Laphing & Tea",
    cuisine: "Momo & Tibetan",
    neighborhood: "Boudhanath, Kathmandu",
    address: "Stupa Circumambulation Ring, Boudha, Kathmandu, Nepal",
    description: "Cozy rooftop tea house steps from Boudhanath Stupa serving handmade spicy yellow laphing, comforting Tibetan thenthuk noodle soup, beef shapta, and warm butter tea.",
    lat: 27.7215,
    lng: 85.362,
    imageUrl: "",
    accentTheme: "slate",
    openDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    openTime: "09:00",
    closeTime: "20:30",
    status: "pending",
    deal: {
      id: "demo-deal-8",
      title: "2-for-1 Thenthuk & Shapta Bowls",
      shortLabel: "2-for-1 Bowls",
      description: "Order any steaming hand-pulled Thenthuk or Thukpa bowl and receive a second noodle soup bowl of equal or lesser value free.",
      exclusions: "Dine-in rooftop seating only. Tibetan butter tea and pastries excluded.",
      allowedDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      validHoursStart: "10:00",
      validHoursEnd: "20:00",
      cooldownDays: 30
    }
  }
];
var seedNepalCatalog = db.transaction((ownerUserId) => {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, password_hash, display_name, role, subscription_status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, 'partner', 'inactive', ?, ?)`
  ).run(ownerUserId, ownerUserId === "catalog-partner" ? "partner-catalog@tablepass.local" : `${ownerUserId}@tablepass.local`, "TablePass Partner", now, now);
  const upsertRest = db.prepare(`
    INSERT INTO restaurants (
      id, owner_user_id, name, cuisine, neighborhood, lat, lng, address, description,
      image_url, accent_theme, open_days, open_time, close_time, opening_hours, status,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      cuisine = excluded.cuisine,
      neighborhood = excluded.neighborhood,
      lat = excluded.lat,
      lng = excluded.lng,
      address = excluded.address,
      description = excluded.description,
      image_url = excluded.image_url,
      accent_theme = excluded.accent_theme,
      open_days = excluded.open_days,
      open_time = excluded.open_time,
      close_time = excluded.close_time,
      opening_hours = excluded.opening_hours,
      status = excluded.status,
      updated_at = excluded.updated_at
  `);
  const upsertDeal = db.prepare(`
    INSERT INTO deals (
      id, restaurant_id, owner_user_id, title, short_label, description, exclusions,
      allowed_days, valid_hours_start, valid_hours_end, valid_days_hours, cooldown_days,
      is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      short_label = excluded.short_label,
      description = excluded.description,
      exclusions = excluded.exclusions,
      allowed_days = excluded.allowed_days,
      valid_hours_start = excluded.valid_hours_start,
      valid_hours_end = excluded.valid_hours_end,
      valid_days_hours = excluded.valid_days_hours,
      cooldown_days = excluded.cooldown_days,
      is_active = 1,
      updated_at = excluded.updated_at
  `);
  for (const r of NEPAL_SEED_DATA) {
    const openingHours = `Daily ${r.openTime}-${r.closeTime}`;
    upsertRest.run(
      r.id,
      ownerUserId,
      r.name,
      r.cuisine,
      r.neighborhood,
      r.lat,
      r.lng,
      r.address,
      r.description,
      r.imageUrl,
      r.accentTheme,
      JSON.stringify(r.openDays),
      r.openTime,
      r.closeTime,
      openingHours,
      r.status,
      now,
      now
    );
    const validDaysHours = `Daily ${r.deal.validHoursStart}-${r.deal.validHoursEnd}`;
    upsertDeal.run(
      r.deal.id,
      r.id,
      ownerUserId,
      r.deal.title,
      r.deal.shortLabel,
      r.deal.description,
      r.deal.exclusions,
      JSON.stringify(r.deal.allowedDays),
      r.deal.validHoursStart,
      r.deal.validHoursEnd,
      validDaysHours,
      r.deal.cooldownDays,
      now,
      now
    );
  }
  return { restaurantsCreated: NEPAL_SEED_DATA.length, dealsCreated: NEPAL_SEED_DATA.length };
});
var existingCount = db.prepare("SELECT COUNT(*) as cnt FROM restaurants").get().cnt;
if (existingCount === 0) {
  seedNepalCatalog("catalog-partner");
}

// server/auth.ts
import crypto3 from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
var firebaseAdminAuth = null;
if (config.firebaseProjectId) {
  const adminApp = getApps().length ? getApp() : initializeApp({ projectId: config.firebaseProjectId });
  firebaseAdminAuth = getAuth(adminApp);
}
async function hashPassword(plain) {
  return bcrypt.hash(plain, 12);
}
async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}
function issueSessionJwt(user) {
  const payload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    typ: "session"
  };
  return jwt.sign(payload, config.jwtSecret, {
    algorithm: "HS256",
    expiresIn: "7d"
  });
}
function getOrSyncFirebaseUser(uid, email, displayName, emailVerified) {
  const normalizedEmail = email.trim().toLowerCase();
  const isBootstrappedAdmin = emailVerified && normalizedEmail === config.adminEmail;
  const existingById = db.prepare("SELECT * FROM users WHERE id = ?").get(uid);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (existingById) {
    if (isBootstrappedAdmin && existingById.role !== "admin") {
      db.prepare("UPDATE users SET role = ?, updated_at = ? WHERE id = ?").run(
        "admin",
        now,
        existingById.id
      );
      return { ...existingById, role: "admin", updated_at: now };
    }
    return existingById;
  }
  const existingByEmail = db.prepare("SELECT * FROM users WHERE email = ?").get(normalizedEmail);
  if (existingByEmail) {
    if (isBootstrappedAdmin && existingByEmail.role !== "admin") {
      db.prepare("UPDATE users SET role = ?, updated_at = ? WHERE id = ?").run(
        "admin",
        now,
        existingByEmail.id
      );
      return { ...existingByEmail, role: "admin", updated_at: now };
    }
    return existingByEmail;
  }
  const assignedRole = isBootstrappedAdmin ? "admin" : "consumer";
  const safeName = (displayName || normalizedEmail.split("@")[0] || "Member").trim().slice(0, 100);
  db.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, role, subscription_status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?, 'inactive', ?, ?)`
  ).run(uid, normalizedEmail, safeName, assignedRole, now, now);
  return db.prepare("SELECT * FROM users WHERE id = ?").get(uid);
}
async function resolveUserFromToken(token) {
  try {
    const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
    if (decoded && decoded.typ === "session" && typeof decoded.sub === "string") {
      const user = db.prepare("SELECT * FROM users WHERE id = ?").get(decoded.sub);
      if (user) return user;
    }
  } catch {
  }
  if (firebaseAdminAuth) {
    try {
      const decoded = await firebaseAdminAuth.verifyIdToken(token);
      if (decoded.uid && decoded.email) {
        return getOrSyncFirebaseUser(
          decoded.uid,
          decoded.email,
          decoded.name || decoded.email.split("@")[0] || "Member",
          Boolean(decoded.email_verified)
        );
      }
    } catch {
      return null;
    }
  }
  return null;
}
function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token.length > 10 && token.length < 4096 ? token : null;
}
async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  const user = await resolveUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: "Invalid or expired authentication token." });
    return;
  }
  req.user = user;
  next();
}
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden. Required role: ${allowedRoles.join(" or ")}.`
      });
      return;
    }
    next();
  };
}
function createUserId() {
  return `usr_${crypto3.randomBytes(12).toString("hex")}`;
}

// server/billing.ts
import Stripe from "stripe";
import { z } from "zod";
var stripe = config.stripeSecretKey ? new Stripe(config.stripeSecretKey) : null;
var CheckoutSchema = z.object({
  plan: z.enum(["monthly", "annual"]).default("monthly")
});
function resolveAllowedPriceId(plan) {
  if (plan === "annual") return config.stripePriceIdAnnual;
  return config.stripePriceIdMonthly;
}
function extractPeriodEndIso(subscription) {
  if (!subscription || typeof subscription !== "object") return null;
  const sub = subscription;
  const unix = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  if (typeof unix === "number" && Number.isFinite(unix)) {
    return new Date(unix * 1e3).toISOString();
  }
  return null;
}
function extractStripeId(val) {
  if (typeof val === "string" && val.length > 0) return val;
  if (val && typeof val === "object" && "id" in val && typeof val.id === "string") {
    return val.id;
  }
  return null;
}
async function createCheckoutSession(req, res) {
  if (!req.user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (!stripe || !isStripeConfigured()) {
    res.status(503).json({
      error: "Stripe billing is not configured yet. Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID_MONTHLY/ANNUAL in your server .env file."
    });
    return;
  }
  const parsed = CheckoutSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid subscription plan requested." });
    return;
  }
  const priceId = resolveAllowedPriceId(parsed.data.plan);
  if (!priceId) {
    res.status(503).json({
      error: `Selected plan (${parsed.data.plan}) is not configured in server environment variables.`
    });
    return;
  }
  const appUrl = resolveSafeAppUrl(req);
  try {
    const sessionParams = {
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: req.user.id,
      metadata: {
        user_id: req.user.id,
        plan: parsed.data.plan
      },
      subscription_data: {
        metadata: {
          user_id: req.user.id,
          plan: parsed.data.plan
        }
      },
      success_url: `${appUrl}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/billing/cancel`,
      allow_promotion_codes: true
    };
    if (req.user.stripe_customer_id) {
      sessionParams.customer = req.user.stripe_customer_id;
    } else {
      sessionParams.customer_email = req.user.email;
    }
    const session = await stripe.checkout.sessions.create(sessionParams);
    res.status(200).json({ url: session.url });
  } catch (err) {
    console.error("Stripe checkout session error:", err);
    res.status(500).json({ error: "Unable to start Stripe Checkout session." });
  }
}
async function createPortalSession(req, res) {
  if (!req.user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (!stripe) {
    res.status(503).json({
      error: "Stripe billing is not configured on this server."
    });
    return;
  }
  if (!req.user.stripe_customer_id) {
    res.status(400).json({
      error: "No Stripe billing account found yet. Subscribe first to open the Customer Portal."
    });
    return;
  }
  const appUrl = resolveSafeAppUrl(req);
  try {
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: req.user.stripe_customer_id,
      return_url: `${appUrl}/history`
    });
    res.status(200).json({ url: portalSession.url });
  } catch (err) {
    console.error("Stripe portal session error:", err);
    res.status(500).json({ error: "Unable to open Stripe Customer Portal." });
  }
}
var applyStripeEventTx = db.transaction(
  (eventId, eventType, apply) => {
    const existing = db.prepare("SELECT event_id FROM stripe_events WHERE event_id = ?").get(eventId);
    if (existing) {
      return { duplicate: true };
    }
    apply();
    db.prepare(
      "INSERT INTO stripe_events (event_id, type, processed_at) VALUES (?, ?, ?)"
    ).run(eventId, eventType, (/* @__PURE__ */ new Date()).toISOString());
    return { duplicate: false };
  }
);
function findUserByCustomerOrMetadata(customerId, metadataUserId) {
  if (metadataUserId) {
    const byId = db.prepare("SELECT * FROM users WHERE id = ?").get(metadataUserId);
    if (byId) return byId;
  }
  if (customerId) {
    return db.prepare("SELECT * FROM users WHERE stripe_customer_id = ?").get(customerId);
  }
  return void 0;
}
async function handleStripeWebhook(req, res) {
  if (!stripe || !config.stripeWebhookSecret) {
    res.status(503).json({
      error: "Stripe webhook secret is not configured on the server."
    });
    return;
  }
  const signature = req.headers["stripe-signature"];
  if (!signature || typeof signature !== "string") {
    res.status(400).json({ error: "Missing Stripe-Signature header." });
    return;
  }
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, config.stripeWebhookSecret);
  } catch (err) {
    console.error("Stripe signature verification failed:", err);
    res.status(400).json({ error: "Invalid Stripe webhook signature." });
    return;
  }
  try {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let fetchedPeriodEnd = null;
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const subId = extractStripeId(session.subscription);
      if (subId) {
        try {
          const sub = await stripe.subscriptions.retrieve(subId);
          fetchedPeriodEnd = extractPeriodEndIso(sub);
        } catch {
          fetchedPeriodEnd = null;
        }
      }
    } else if (event.type === "invoice.payment_succeeded") {
      const invoice = event.data.object;
      const parentSub = invoice.parent?.subscription_details?.subscription;
      const subId = extractStripeId(invoice.subscription ?? parentSub);
      if (subId) {
        try {
          const sub = await stripe.subscriptions.retrieve(subId);
          fetchedPeriodEnd = extractPeriodEndIso(sub);
        } catch {
          fetchedPeriodEnd = null;
        }
      }
    }
    const result = applyStripeEventTx(event.id, event.type, () => {
      switch (event.type) {
        case "checkout.session.completed": {
          const session = event.data.object;
          const customerId = extractStripeId(session.customer);
          const userId = session.client_reference_id || session.metadata?.user_id || null;
          const user = findUserByCustomerOrMetadata(customerId, userId);
          if (user) {
            db.prepare(
              `UPDATE users
               SET stripe_customer_id = COALESCE(?, stripe_customer_id),
                   subscription_status = 'active',
                   subscription_current_period_end = COALESCE(?, subscription_current_period_end),
                   updated_at = ?
               WHERE id = ?`
            ).run(customerId, fetchedPeriodEnd, now, user.id);
          }
          break;
        }
        case "invoice.payment_succeeded": {
          const invoice = event.data.object;
          const customerId = extractStripeId(invoice.customer);
          const linePeriodEnd = invoice.lines?.data?.[0]?.period?.end ? new Date(invoice.lines.data[0].period.end * 1e3).toISOString() : null;
          const periodEnd = fetchedPeriodEnd || linePeriodEnd;
          const user = findUserByCustomerOrMetadata(customerId, null);
          if (user) {
            db.prepare(
              `UPDATE users
               SET subscription_status = 'active',
                   subscription_current_period_end = COALESCE(?, subscription_current_period_end),
                   updated_at = ?
               WHERE id = ?`
            ).run(periodEnd, now, user.id);
          }
          break;
        }
        case "invoice.payment_failed": {
          const invoice = event.data.object;
          const customerId = extractStripeId(invoice.customer);
          const user = findUserByCustomerOrMetadata(customerId, null);
          if (user) {
            db.prepare(
              `UPDATE users SET subscription_status = 'past_due', updated_at = ? WHERE id = ?`
            ).run(now, user.id);
          }
          break;
        }
        case "customer.subscription.updated":
        case "customer.subscription.deleted": {
          const subscription = event.data.object;
          const customerId = extractStripeId(subscription.customer);
          const userId = subscription.metadata?.user_id || null;
          const status = event.type === "customer.subscription.deleted" ? "canceled" : subscription.status;
          const periodEnd = extractPeriodEndIso(subscription);
          const user = findUserByCustomerOrMetadata(customerId, userId);
          if (user) {
            db.prepare(
              `UPDATE users
               SET stripe_customer_id = COALESCE(?, stripe_customer_id),
                   subscription_status = ?,
                   subscription_current_period_end = COALESCE(?, subscription_current_period_end),
                   updated_at = ?
               WHERE id = ?`
            ).run(customerId, status, periodEnd, now, user.id);
          }
          break;
        }
        default:
          break;
      }
    });
    res.status(200).json({ received: true, duplicate: result.duplicate });
  } catch (err) {
    console.error("Error processing Stripe webhook:", err);
    res.status(500).json({ error: "Webhook processing failed." });
  }
}
function getBillingConfigStatus() {
  return {
    configured: isStripeConfigured(),
    monthlyAvailable: Boolean(config.stripeSecretKey && config.stripePriceIdMonthly),
    annualAvailable: Boolean(config.stripeSecretKey && config.stripePriceIdAnnual)
  };
}

// server.ts
var ALLOWED_CUISINES = [
  "Nepali",
  "Newari",
  "Thakali",
  "Momo & Tibetan",
  "Grill & Sekuwa",
  "Maithili & Indian",
  "Biryani & Tandoor",
  "Bakery & Cafe",
  "Italian",
  "Japanese",
  "Levantine",
  "Burgers",
  "Mexican",
  "Bakery & Brunch",
  "Bistro",
  "Thai"
];
var ALLOWED_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
var TIME_REGEX = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
var ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
var RegisterSchema = z2.object({
  email: z2.string().trim().email().max(200),
  password: z2.string().min(8).max(128),
  displayName: z2.string().trim().min(1).max(100),
  // Strictly disallow 'admin' self-assignment
  role: z2.enum(["consumer", "partner"]).default("consumer")
});
var LoginSchema = z2.object({
  email: z2.string().trim().email().max(200),
  password: z2.string().min(1).max(128)
});
var CreateRestaurantSchema = z2.object({
  name: z2.string().trim().min(2).max(100),
  cuisine: z2.enum(ALLOWED_CUISINES),
  neighborhood: z2.string().trim().min(2).max(80),
  address: z2.string().trim().min(5).max(180),
  description: z2.string().trim().min(10).max(500),
  lat: z2.number().min(-90).max(90),
  lng: z2.number().min(-180).max(180),
  imageUrl: z2.string().trim().max(300).optional().default(""),
  accentTheme: z2.string().trim().max(40).optional().default("emerald"),
  openDays: z2.array(z2.enum(ALLOWED_DAYS)).min(1).max(7).default(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]),
  openTime: z2.string().regex(TIME_REGEX),
  closeTime: z2.string().regex(TIME_REGEX)
});
var CreateDealSchema = z2.object({
  restaurantId: z2.string().regex(ID_REGEX),
  title: z2.string().trim().min(3).max(100),
  shortLabel: z2.string().trim().min(2).max(24),
  description: z2.string().trim().min(10).max(500),
  exclusions: z2.string().trim().min(3).max(400),
  allowedDays: z2.array(z2.enum(ALLOWED_DAYS)).min(1).max(7),
  validHoursStart: z2.string().regex(TIME_REGEX),
  validHoursEnd: z2.string().regex(TIME_REGEX),
  cooldownDays: z2.number().int().min(1).max(365),
  isActive: z2.boolean().optional().default(true)
});
var UpdateDealSchema = CreateDealSchema.omit({ restaurantId: true }).partial();
var CreateRedemptionSchema = z2.object({
  dealId: z2.string().regex(ID_REGEX)
});
var VerifyRedemptionSchema = z2.object({
  input: z2.string().trim().min(4).max(200),
  restaurantId: z2.string().regex(ID_REGEX).optional()
});
var ModerateRestaurantSchema = z2.object({
  status: z2.enum(["approved", "rejected", "pending"])
});
function formatDaysShort(days) {
  if (days.length === 7) return "Daily";
  return days.join(", ");
}
function makeId(prefix) {
  return `${prefix}_${crypto4.randomBytes(8).toString("hex")}`;
}
function parseVerificationInput(raw) {
  const trimmed = raw.trim();
  const qrMatch = trimmed.match(/^TABLEPASS:CODE:([A-Z0-9]{6}):ID:([a-zA-Z0-9_-]+)$/i);
  if (qrMatch) {
    return { code: qrMatch[1].toUpperCase(), redemptionId: qrMatch[2] };
  }
  const normalized = trimmed.replace(/[\s-]+/g, "").toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(normalized)) {
    return { code: normalized };
  }
  return {};
}
function buildSafeCorsOrigins() {
  const origins = /* @__PURE__ */ new Set([
    `http://localhost:${config.port}`,
    `http://127.0.0.1:${config.port}`,
    "http://localhost:3000",
    "http://127.0.0.1:3000"
  ]);
  if (config.appUrl) {
    try {
      origins.add(new URL(config.appUrl).origin);
    } catch {
    }
  }
  return origins;
}
var allowedOrigins = buildSafeCorsOrigins();
var app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(
  helmet({
    frameguard: false,
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: config.isProduction && process.env.ALLOW_HTTP !== "1" ? {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "https://apis.google.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:", "https://*.basemaps.cartocdn.com", "https://*.tile.openstreetmap.org", "https://*.googleusercontent.com"],
        connectSrc: [
          "'self'",
          "https://*.googleapis.com",
          "https://*.firebaseio.com",
          "https://*.firebaseapp.com",
          "https://identitytoolkit.googleapis.com",
          "https://securetoken.googleapis.com"
        ],
        frameSrc: ["'self'", "https://*.firebaseapp.com", "https://accounts.google.com", "https://checkout.stripe.com"]
      }
    } : false,
    hsts: config.isProduction && process.env.ALLOW_HTTP !== "1" ? { maxAge: 31536e3, includeSubDomains: true } : false
  })
);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.has(origin) || origin.endsWith(".run.app")) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Stripe-Signature"]
  })
);
app.post(
  "/api/webhook/stripe",
  express.raw({ type: "application/json", limit: "1mb" }),
  (req, res) => {
    void handleStripeWebhook(req, res);
  }
);
app.use(express.json({ limit: "64kb" }));
var authLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many authentication attempts. Please try again in 15 minutes." }
});
var verifyLimiter = rateLimit({
  windowMs: 1 * 60 * 1e3,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many code verification attempts. Please wait a minute and try again." }
});
var redeemLimiter = rateLimit({
  windowMs: 5 * 60 * 1e3,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many voucher requests. Please wait a moment." }
});
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", billing: getBillingConfigStatus() });
});
app.get("/api/billing/status", (_req, res) => {
  res.json(getBillingConfigStatus());
});
app.post("/api/auth/register", authLimiter, async (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid registration input." });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) {
    res.status(409).json({ error: "An account with this email already exists." });
    return;
  }
  const id = createUserId();
  const passwordHash = await hashPassword(parsed.data.password);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  db.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, role, subscription_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'inactive', ?, ?)`
  ).run(id, email, passwordHash, parsed.data.displayName, parsed.data.role, now, now);
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  const token = issueSessionJwt(user);
  res.status(201).json({ token, user: sanitizeUser(user) });
});
app.post("/api/auth/login", authLimiter, async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please provide a valid email and password." });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  if (!user || !user.password_hash) {
    res.status(401).json({ error: "Invalid email or password." });
    return;
  }
  const ok = await verifyPassword(parsed.data.password, user.password_hash);
  if (!ok) {
    res.status(401).json({ error: "Invalid email or password." });
    return;
  }
  const token = issueSessionJwt(user);
  res.json({ token, user: sanitizeUser(user) });
});
app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({
    user: sanitizeUser(req.user),
    billing: getBillingConfigStatus()
  });
});
app.get("/api/restaurants", (_req, res) => {
  const rows = db.prepare("SELECT * FROM restaurants WHERE status = 'approved' ORDER BY name ASC").all();
  res.json({ restaurants: rows.map(serializeRestaurant) });
});
app.get("/api/deals", (_req, res) => {
  const rows = db.prepare(
    `SELECT d.*, r.name AS restaurant_name, r.status AS restaurant_status
       FROM deals d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.is_active = 1 AND r.status = 'approved'
       ORDER BY r.name ASC`
  ).all();
  res.json({
    deals: rows.map(
      (row) => serializeDeal(row, row.restaurant_name, row.restaurant_status === "approved")
    )
  });
});
app.get("/api/deals/:dealId", (req, res) => {
  const dealId = String(req.params.dealId || "");
  if (!ID_REGEX.test(dealId)) {
    res.status(400).json({ error: "Invalid deal ID." });
    return;
  }
  const row = db.prepare(
    `SELECT d.*, r.name AS restaurant_name, r.status AS restaurant_status
       FROM deals d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = ? AND d.is_active = 1 AND r.status = 'approved'`
  ).get(dealId);
  if (!row) {
    res.status(404).json({ error: "Deal not found." });
    return;
  }
  const restaurant = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(row.restaurant_id);
  res.json({
    deal: serializeDeal(row, row.restaurant_name, row.restaurant_status === "approved"),
    restaurant: serializeRestaurant(restaurant)
  });
});
var createRedemptionTx = db.transaction((userId, dealId) => {
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  if (!user) return { ok: false, status: 401, error: "User not found." };
  if (user.subscription_status !== "active") {
    return {
      ok: false,
      status: 403,
      error: "An active TablePass subscription is required to redeem deals."
    };
  }
  const deal = db.prepare(
    `SELECT d.*, r.name AS restaurant_name, r.status AS restaurant_status
       FROM deals d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = ?`
  ).get(dealId);
  if (!deal || deal.is_active !== 1 || deal.restaurant_status !== "approved") {
    return { ok: false, status: 404, error: "This deal is not currently available." };
  }
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const lastRedeemed = db.prepare(
    `SELECT redeemed_at, cooldown_days
       FROM redemptions
       WHERE user_id = ? AND deal_id = ? AND status = 'redeemed' AND redeemed_at IS NOT NULL
       ORDER BY redeemed_at DESC
       LIMIT 1`
  ).get(userId, dealId);
  if (lastRedeemed) {
    const nextEligibleMs = Date.parse(lastRedeemed.redeemed_at) + lastRedeemed.cooldown_days * 24 * 60 * 60 * 1e3;
    if (nextEligibleMs > nowMs) {
      return {
        ok: false,
        status: 409,
        error: `Cooldown active. You can redeem this deal again on ${new Date(
          nextEligibleMs
        ).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.`
      };
    }
  }
  db.prepare(
    `UPDATE redemptions
     SET status = 'expired'
     WHERE user_id = ? AND deal_id = ? AND status = 'pending' AND expires_at <= ?`
  ).run(userId, dealId, nowIso);
  const existingPending = db.prepare(
    `SELECT * FROM redemptions
       WHERE user_id = ? AND deal_id = ? AND status = 'pending' AND expires_at > ?
       ORDER BY created_at DESC
       LIMIT 1`
  ).get(userId, dealId, nowIso);
  if (existingPending) {
    return { ok: true, redemption: serializeRedemption(existingPending) };
  }
  const id = makeId("rdm");
  const code = generateRedemptionCode();
  const qrToken = generateQrToken(code, id);
  const expiresAt = new Date(nowMs + 15 * 60 * 1e3).toISOString();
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
  const created = db.prepare("SELECT * FROM redemptions WHERE id = ?").get(id);
  return { ok: true, redemption: serializeRedemption(created) };
});
app.post(
  "/api/redemptions",
  requireAuth,
  redeemLimiter,
  (req, res) => {
    const parsed = CreateRedemptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid deal ID." });
      return;
    }
    const result = createRedemptionTx.immediate(req.user.id, parsed.data.dealId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ redemption: result.redemption });
  }
);
app.get("/api/me/redemptions", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM redemptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100").all(req.user.id);
  const cooldowns = computeUserCooldowns(req.user.id);
  res.json({
    redemptions: rows.map(serializeRedemption),
    cooldowns
  });
});
function computeUserCooldowns(userId) {
  const rows = db.prepare(
    `SELECT deal_id, restaurant_id, redeemed_at, cooldown_days, id
       FROM redemptions
       WHERE user_id = ? AND status = 'redeemed' AND redeemed_at IS NOT NULL
       ORDER BY redeemed_at DESC`
  ).all(userId);
  const map = /* @__PURE__ */ new Map();
  for (const row of rows) {
    if (map.has(row.deal_id)) continue;
    const nextMs = Date.parse(row.redeemed_at) + row.cooldown_days * 24 * 60 * 60 * 1e3;
    map.set(row.deal_id, {
      dealId: row.deal_id,
      restaurantId: row.restaurant_id,
      lastRedemptionId: row.id,
      lastRedeemedAt: row.redeemed_at,
      cooldownDays: row.cooldown_days,
      nextEligibleAt: new Date(nextMs).toISOString()
    });
  }
  return Array.from(map.values());
}
app.post("/api/billing/create-checkout-session", requireAuth, (req, res) => {
  void createCheckoutSession(req, res);
});
app.post("/api/billing/create-portal-session", requireAuth, (req, res) => {
  void createPortalSession(req, res);
});
app.get(
  "/api/partner/overview",
  requireAuth,
  requireRole("partner", "admin"),
  (req, res) => {
    const isAdmin = req.user.role === "admin";
    const restaurants = isAdmin ? db.prepare("SELECT * FROM restaurants ORDER BY name ASC").all() : db.prepare("SELECT * FROM restaurants WHERE owner_user_id = ? ORDER BY name ASC").all(req.user.id);
    const restIds = restaurants.map((r) => r.id);
    let deals = [];
    let redemptions = [];
    if (restIds.length > 0) {
      const placeholders = restIds.map(() => "?").join(",");
      deals = db.prepare(
        `SELECT d.*, r.name AS restaurant_name, r.status AS restaurant_status
           FROM deals d
           JOIN restaurants r ON r.id = d.restaurant_id
           WHERE d.restaurant_id IN (${placeholders})
           ORDER BY d.created_at DESC`
      ).all(...restIds);
      redemptions = db.prepare(
        `SELECT * FROM redemptions
           WHERE restaurant_id IN (${placeholders})
           ORDER BY created_at DESC
           LIMIT 200`
      ).all(...restIds);
    }
    res.json({
      restaurants: restaurants.map(serializeRestaurant),
      deals: deals.map((d) => serializeDeal(d, d.restaurant_name, d.restaurant_status === "approved")),
      redemptions: redemptions.map(serializeRedemption)
    });
  }
);
app.post(
  "/api/partner/restaurants",
  requireAuth,
  requireRole("partner", "admin"),
  (req, res) => {
    const parsed = CreateRestaurantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid restaurant input." });
      return;
    }
    const id = makeId("rest");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const openingHours = `${formatDaysShort(parsed.data.openDays)} ${parsed.data.openTime}-${parsed.data.closeTime}`;
    const status = req.user.role === "admin" ? "approved" : "pending";
    db.prepare(
      `INSERT INTO restaurants (
        id, owner_user_id, name, cuisine, neighborhood, lat, lng, address, description,
        image_url, accent_theme, open_days, open_time, close_time, opening_hours, status,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user.id,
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
    const row = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(id);
    res.status(201).json({ restaurant: serializeRestaurant(row) });
  }
);
app.post(
  "/api/partner/deals",
  requireAuth,
  requireRole("partner", "admin"),
  (req, res) => {
    const parsed = CreateDealSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid deal input." });
      return;
    }
    const rest = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(parsed.data.restaurantId);
    if (!rest) {
      res.status(404).json({ error: "Restaurant not found." });
      return;
    }
    if (req.user.role !== "admin" && rest.owner_user_id !== req.user.id) {
      res.status(403).json({ error: "Forbidden. You can only manage deals for your own restaurant." });
      return;
    }
    const id = makeId("deal");
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
    const row = db.prepare("SELECT * FROM deals WHERE id = ?").get(id);
    res.status(201).json({
      deal: serializeDeal(row, rest.name, rest.status === "approved")
    });
  }
);
app.patch(
  "/api/partner/deals/:dealId",
  requireAuth,
  requireRole("partner", "admin"),
  (req, res) => {
    const dealId = String(req.params.dealId || "");
    if (!ID_REGEX.test(dealId)) {
      res.status(400).json({ error: "Invalid deal ID." });
      return;
    }
    const parsed = UpdateDealSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid deal update." });
      return;
    }
    const existing = db.prepare("SELECT * FROM deals WHERE id = ?").get(dealId);
    if (!existing) {
      res.status(404).json({ error: "Deal not found." });
      return;
    }
    const rest = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(existing.restaurant_id);
    if (req.user.role !== "admin" && rest.owner_user_id !== req.user.id) {
      res.status(403).json({ error: "Forbidden. You can only edit deals for your own restaurant." });
      return;
    }
    const nextDays = parsed.data.allowedDays ?? JSON.parse(existing.allowed_days);
    const nextStart = parsed.data.validHoursStart ?? existing.valid_hours_start;
    const nextEnd = parsed.data.validHoursEnd ?? existing.valid_hours_end;
    const validDaysHours = `${formatDaysShort(nextDays)} ${nextStart}-${nextEnd}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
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
      parsed.data.isActive !== void 0 ? parsed.data.isActive ? 1 : 0 : existing.is_active,
      now,
      dealId
    );
    const updated = db.prepare("SELECT * FROM deals WHERE id = ?").get(dealId);
    res.json({
      deal: serializeDeal(updated, rest.name, rest.status === "approved")
    });
  }
);
app.delete(
  "/api/partner/deals/:dealId",
  requireAuth,
  requireRole("partner", "admin"),
  (req, res) => {
    const dealId = String(req.params.dealId || "");
    if (!ID_REGEX.test(dealId)) {
      res.status(400).json({ error: "Invalid deal ID." });
      return;
    }
    const existing = db.prepare("SELECT * FROM deals WHERE id = ?").get(dealId);
    if (!existing) {
      res.status(404).json({ error: "Deal not found." });
      return;
    }
    const rest = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(existing.restaurant_id);
    if (req.user.role !== "admin" && rest.owner_user_id !== req.user.id) {
      res.status(403).json({ error: "Forbidden. You can only delete deals for your own restaurant." });
      return;
    }
    const hasRedemptions = db.prepare("SELECT COUNT(*) as cnt FROM redemptions WHERE deal_id = ?").get(dealId);
    if (hasRedemptions.cnt > 0) {
      db.prepare("UPDATE deals SET is_active = 0, updated_at = ? WHERE id = ?").run(
        (/* @__PURE__ */ new Date()).toISOString(),
        dealId
      );
      res.json({ deleted: false, paused: true, message: "Deal paused to preserve redemption history." });
      return;
    }
    db.prepare("DELETE FROM deals WHERE id = ?").run(dealId);
    res.json({ deleted: true });
  }
);
var verifyRedemptionAtomicTx = db.transaction(
  (actor, rawInput, scopedRestaurantId) => {
    const parsed = parseVerificationInput(rawInput);
    if (!parsed.code && !parsed.redemptionId) {
      return {
        ok: false,
        status: 400,
        error: "Enter a valid 6-character code or full QR payload."
      };
    }
    let voucher;
    if (parsed.redemptionId) {
      voucher = db.prepare("SELECT * FROM redemptions WHERE id = ?").get(parsed.redemptionId);
    } else if (parsed.code) {
      if (scopedRestaurantId) {
        voucher = db.prepare(
          "SELECT * FROM redemptions WHERE code = ? AND restaurant_id = ? ORDER BY created_at DESC LIMIT 1"
        ).get(parsed.code, scopedRestaurantId);
      }
      if (!voucher) {
        voucher = db.prepare("SELECT * FROM redemptions WHERE code = ? ORDER BY created_at DESC LIMIT 1").get(parsed.code);
      }
    }
    if (!voucher) {
      return { ok: false, status: 404, error: "Voucher code not found." };
    }
    const restaurant = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(voucher.restaurant_id);
    if (!restaurant) {
      return { ok: false, status: 404, error: "Associated restaurant not found." };
    }
    if (actor.role !== "admin" && restaurant.owner_user_id !== actor.id) {
      return {
        ok: false,
        status: 403,
        error: "Forbidden. This voucher belongs to another restaurant."
      };
    }
    if (scopedRestaurantId && voucher.restaurant_id !== scopedRestaurantId) {
      return {
        ok: false,
        status: 409,
        error: `This voucher is for "${voucher.restaurant_name}", not the currently selected venue.`
      };
    }
    if (voucher.status === "redeemed") {
      return {
        ok: false,
        status: 409,
        error: `Already redeemed at ${voucher.redeemed_at}. Double redemption blocked.`
      };
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (voucher.status === "expired" || Date.parse(voucher.expires_at) <= nowMs) {
      db.prepare("UPDATE redemptions SET status = 'expired' WHERE id = ?").run(voucher.id);
      return {
        ok: false,
        status: 409,
        error: "This voucher has expired. Ask the diner to generate a fresh code."
      };
    }
    const customer = db.prepare("SELECT * FROM users WHERE id = ?").get(voucher.user_id);
    if (!customer || customer.subscription_status !== "active") {
      return {
        ok: false,
        status: 403,
        error: "Diner does not have an active TablePass subscription."
      };
    }
    const deal = db.prepare("SELECT * FROM deals WHERE id = ?").get(voucher.deal_id);
    const cooldownDays = deal?.cooldown_days ?? voucher.cooldown_days;
    const priorRedeemed = db.prepare(
      `SELECT redeemed_at, cooldown_days
         FROM redemptions
         WHERE user_id = ? AND deal_id = ? AND status = 'redeemed' AND redeemed_at IS NOT NULL
         ORDER BY redeemed_at DESC
         LIMIT 1`
    ).get(voucher.user_id, voucher.deal_id);
    if (priorRedeemed) {
      const nextEligibleMs = Date.parse(priorRedeemed.redeemed_at) + Math.max(priorRedeemed.cooldown_days, cooldownDays) * 24 * 60 * 60 * 1e3;
      if (nextEligibleMs > nowMs) {
        return {
          ok: false,
          status: 409,
          error: `Customer is still inside cooldown until ${new Date(
            nextEligibleMs
          ).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.`
        };
      }
    }
    const updateInfo = db.prepare(
      `UPDATE redemptions
         SET status = 'redeemed', redeemed_at = ?, verified_by = ?
         WHERE id = ? AND status = 'pending'`
    ).run(nowIso, actor.id, voucher.id);
    if (updateInfo.changes !== 1) {
      return {
        ok: false,
        status: 409,
        error: "Voucher was already redeemed by another request."
      };
    }
    const updated = db.prepare("SELECT * FROM redemptions WHERE id = ?").get(voucher.id);
    return {
      ok: true,
      redemption: serializeRedemption(updated),
      cooldownDays
    };
  }
);
app.post(
  "/api/partner/redemptions/verify",
  requireAuth,
  requireRole("partner", "admin"),
  verifyLimiter,
  (req, res) => {
    const parsed = VerifyRedemptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please provide a valid 6-character code or QR payload." });
      return;
    }
    const result = verifyRedemptionAtomicTx.immediate(
      req.user,
      parsed.data.input,
      parsed.data.restaurantId
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      redemption: result.redemption,
      cooldownDays: result.cooldownDays
    });
  }
);
app.get(
  "/api/admin/overview",
  requireAuth,
  requireRole("admin"),
  (_req, res) => {
    const restaurants = db.prepare("SELECT * FROM restaurants ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, name ASC").all();
    const users = db.prepare("SELECT * FROM users ORDER BY created_at DESC LIMIT 200").all();
    const redemptions = db.prepare("SELECT * FROM redemptions ORDER BY created_at DESC LIMIT 200").all();
    res.json({
      restaurants: restaurants.map(serializeRestaurant),
      users: users.map(sanitizeUser),
      redemptions: redemptions.map(serializeRedemption)
    });
  }
);
app.patch(
  "/api/admin/restaurants/:restaurantId/status",
  requireAuth,
  requireRole("admin"),
  (req, res) => {
    const restaurantId = String(req.params.restaurantId || "");
    if (!ID_REGEX.test(restaurantId)) {
      res.status(400).json({ error: "Invalid restaurant ID." });
      return;
    }
    const parsed = ModerateRestaurantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid status. Use pending, approved, or rejected." });
      return;
    }
    const existing = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(restaurantId);
    if (!existing) {
      res.status(404).json({ error: "Restaurant not found." });
      return;
    }
    db.prepare("UPDATE restaurants SET status = ?, updated_at = ? WHERE id = ?").run(
      parsed.data.status,
      (/* @__PURE__ */ new Date()).toISOString(),
      restaurantId
    );
    const updated = db.prepare("SELECT * FROM restaurants WHERE id = ?").get(restaurantId);
    res.json({ restaurant: serializeRestaurant(updated) });
  }
);
app.post(
  "/api/admin/seed",
  requireAuth,
  requireRole("admin"),
  (req, res) => {
    const result = seedNepalCatalog(req.user.id);
    res.json(result);
  }
);
app.use("/api/*", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
async function startServer() {
  if (!config.isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path3.resolve(process.cwd(), "dist");
    if (fs3.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path3.join(distDir, "index.html"));
      });
    }
  }
  app.listen(config.port, "0.0.0.0", () => {
    console.log(`TablePass server listening on http://localhost:${config.port}`);
  });
}
void startServer();
