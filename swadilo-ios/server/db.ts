import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { config } from './env.ts';

function resolveSqlitePath(rawPath: string): string {
  // Handle optional file: URI style DATABASE_URL values gracefully
  const cleaned = rawPath.startsWith('file:') ? rawPath.slice('file:'.length) : rawPath;
  const resolved = path.resolve(process.cwd(), cleaned);
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return resolved;
}

export const dbPath = resolveSqlitePath(config.sqlitePath);
export const db = new Database(dbPath);

// Production SQLite settings: WAL mode + busy timeout + foreign keys
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
db.pragma('foreign_keys = ON');

// Initialize schema tables matching MVP specification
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

export interface DbUserRow {
  id: string;
  email: string;
  password_hash: string | null;
  display_name: string;
  role: 'consumer' | 'partner' | 'admin';
  stripe_customer_id: string | null;
  subscription_status: string;
  subscription_current_period_end: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbRestaurantRow {
  id: string;
  owner_user_id: string;
  name: string;
  cuisine: string;
  neighborhood: string;
  lat: number;
  lng: number;
  address: string;
  description: string;
  image_url: string;
  accent_theme: string;
  open_days: string;
  open_time: string;
  close_time: string;
  opening_hours: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  updated_at: string;
}

export interface DbDealRow {
  id: string;
  restaurant_id: string;
  owner_user_id: string;
  title: string;
  short_label: string;
  description: string;
  exclusions: string;
  allowed_days: string;
  valid_hours_start: string;
  valid_hours_end: string;
  valid_days_hours: string;
  cooldown_days: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface DbRedemptionRow {
  id: string;
  user_id: string;
  user_display_name: string;
  deal_id: string;
  deal_title: string;
  restaurant_id: string;
  restaurant_name: string;
  code: string;
  qr_token: string;
  status: 'pending' | 'redeemed' | 'expired';
  cooldown_days: number;
  created_at: string;
  redeemed_at: string | null;
  expires_at: string;
  verified_by: string | null;
}

export function sanitizeUser(row: DbUserRow) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    hasStripeCustomer: Boolean(row.stripe_customer_id),
    subscriptionStatus: row.subscription_status,
    subscriptionCurrentPeriodEnd: row.subscription_current_period_end,
    membershipActive: row.subscription_status === 'active',
    createdAt: row.created_at,
  };
}

export function serializeRestaurant(row: DbRestaurantRow) {
  let openDays: string[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  try {
    openDays = JSON.parse(row.open_days) as string[];
  } catch {
    // Fallback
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
    updatedAt: row.updated_at,
  };
}

export function serializeDeal(row: DbDealRow, restaurantName: string, restaurantApproved: boolean) {
  let allowedDays: string[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  try {
    allowedDays = JSON.parse(row.allowed_days) as string[];
  } catch {
    // Fallback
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
    updatedAt: row.updated_at,
  };
}

export function serializeRedemption(row: DbRedemptionRow) {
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
    verifiedBy: row.verified_by,
  };
}

export function generateRedemptionCode(): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += charset[bytes[i] % charset.length];
  }
  return code;
}

export function generateQrToken(code: string, id: string): string {
  return `TABLEPASS:CODE:${code}:ID:${id}`;
}

export const NEPAL_SEED_DATA = [
  {
    id: 'demo-rest-1',
    name: 'Honacha Newari Kitchen',
    cuisine: 'Newari',
    neighborhood: 'Patan, Kathmandu',
    address: 'Mangal Bazaar Courtyard, Lalitpur, Kathmandu Valley, Nepal',
    description:
      'Heritage brick-courtyard kitchen serving authentic Newari samay baji sets with smoked buffalo choila, crispy lentil bara, roasted black soybeans, and homemade achar.',
    lat: 27.6728,
    lng: 85.3253,
    imageUrl: '/src/assets/images/nepali_newari_khaja_1797693063202.jpg',
    accentTheme: 'amber',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    openTime: '11:00',
    closeTime: '22:00',
    status: 'approved' as const,
    deal: {
      id: 'demo-deal-1',
      title: '2-for-1 Newari Khaja Sets',
      shortLabel: '2-for-1 Khaja',
      description:
        'Order any full Samay Baji or Mixed Newari Khaja platter (buff, chicken, or veg) and receive a second khaja set of equal or lesser value free.',
      exclusions: 'Dine-in only. Aila and Chhyang house beverages billed separately. One voucher per table.',
      allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      validHoursStart: '11:30',
      validHoursEnd: '21:30',
      cooldownDays: 90,
    },
  },
  {
    id: 'demo-rest-2',
    name: 'Jhol Momo House',
    cuisine: 'Momo & Tibetan',
    neighborhood: 'Jhamsikhel, Kathmandu',
    address: 'Jhamsikhel Road, Near Sanepa Chowk, Kathmandu, Nepal',
    description:
      'Beloved valley momo counter known for hand-pleated buff, chicken, and paneer dumplings steeped in rich roasted sesame, timur pepper, and charred tomato jhol broth.',
    lat: 27.6798,
    lng: 85.3135,
    imageUrl: '/src/assets/images/nepali_jhol_momo_1797693062970.jpg',
    accentTheme: 'rose',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    openTime: '11:00',
    closeTime: '21:30',
    status: 'approved' as const,
    deal: {
      id: 'demo-deal-2',
      title: '2-for-1 Steamed Jhol Momo Platters',
      shortLabel: '2-for-1 Momo',
      description:
        'Purchase any full plate of Chicken, Buff, or Veg Jhol Momo and enjoy a second steaming platter in our signature sesame-timur broth free.',
      exclusions: 'Dine-in only. Excludes fried or C-momo upgrades and cold drinks. Not valid during major festival holidays.',
      allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      validHoursStart: '11:30',
      validHoursEnd: '21:00',
      cooldownDays: 30,
    },
  },
  {
    id: 'demo-rest-3',
    name: 'Mustang Thakali Chulo',
    cuisine: 'Thakali',
    neighborhood: 'Thamel, Kathmandu',
    address: 'Chaksibari Marg, Thamel, Kathmandu 44600, Nepal',
    description:
      'Warm timber dining room preparing traditional brass-plate Thakali dal bhat with organic Mustang black lentils, jimbu-tempered ghee, seasonal saag, and slow-cooked chicken or mutton curry.',
    lat: 27.7154,
    lng: 85.3123,
    imageUrl: '/src/assets/images/nepali_thakali_thali_1797693064833.jpg',
    accentTheme: 'ochre',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    openTime: '10:30',
    closeTime: '22:30',
    status: 'approved' as const,
    deal: {
      id: 'demo-deal-3',
      title: '2-for-1 Traditional Thakali Sets',
      shortLabel: '2-for-1 Thakali',
      description:
        'Order any Classic Chicken, Veg, or Fish Thakali Khana Set served on brassware with unlimited dal and saag refills, and get a second set complimentary.',
      exclusions: 'Dine-in only. Local mutton upgrade incurs a small surcharge. Show voucher before ordering.',
      allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      validHoursStart: '11:00',
      validHoursEnd: '22:00',
      cooldownDays: 60,
    },
  },
  {
    id: 'demo-rest-4',
    name: 'Fewa Lakeside Grill',
    cuisine: 'Grill & Sekuwa',
    neighborhood: 'Lakeside, Pokhara',
    address: 'Baidam Marg, Lakeside Ward 6, Pokhara 33700, Nepal',
    description:
      'Open-air lakeside terrace overlooking Fewa Lake and the Annapurna range, grilling whole herb-crusted Himalayan trout and smoky charcoal chicken and pork sekuwa over live coals.',
    lat: 28.2096,
    lng: 83.9595,
    imageUrl: '/src/assets/images/nepali_sekuwa_trout_1797693063530.jpg',
    accentTheme: 'emerald',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    openTime: '12:00',
    closeTime: '23:00',
    status: 'approved' as const,
    deal: {
      id: 'demo-deal-4',
      title: '2-for-1 Lakeside Trout & Sekuwa',
      shortLabel: '2-for-1 Grill',
      description:
        'Order any whole grilled Himalayan Rainbow Trout or full Charcoal Sekuwa platter and receive a second main dish of equal or lesser value free.',
      exclusions: 'Dine-in terrace seating only. Beverages, live-music cover charges, and sides excluded.',
      allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      validHoursStart: '12:30',
      validHoursEnd: '22:30',
      cooldownDays: 90,
    },
  },
  {
    id: 'demo-rest-5',
    name: 'Annapurna Hearth & Bakery',
    cuisine: 'Bakery & Cafe',
    neighborhood: 'Damside, Pokhara',
    address: 'Pardi Road, Damside, Pokhara 33700, Nepal',
    description:
      'Sunlit morning cafe with mountain-view balconies serving crisp golden Sel Roti, clay-cup spiced masala chiya, Himalayan wild-honey toast, and freshly roasted Ilam & Gulmi coffee.',
    lat: 28.198,
    lng: 83.9635,
    imageUrl: '/src/assets/images/nepali_brunch_chiya_1797693062853.jpg',
    accentTheme: 'sage',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    openTime: '07:00',
    closeTime: '19:00',
    status: 'approved' as const,
    deal: {
      id: 'demo-deal-5',
      title: '2-for-1 Himalayan Breakfast Plates',
      shortLabel: '2-for-1 Brunch',
      description:
        'Enjoy two signature breakfast plates — choose from Sel Roti & Tarkari, Yak-Cheese Sourdough Toast, or Mountain Granola Bowls — for the price of one.',
      exclusions: 'Valid for dine-in morning and afternoon service. Specialty pour-overs and take-home loaves excluded.',
      allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      validHoursStart: '07:30',
      validHoursEnd: '18:00',
      cooldownDays: 45,
    },
  },
  {
    id: 'demo-rest-6',
    name: 'Purbeli Handi & Tandoor',
    cuisine: 'Biryani & Tandoor',
    neighborhood: 'Main Road, Biratnagar',
    address: 'Hospital Chowk, Main Road, Biratnagar 56613, Nepal',
    description:
      'Eastern Terai kitchen specializing in slow-sealed terracotta mutton and chicken handi biryani layered with saffron basmati, caramelized onions, and charcoal-fired tandoori kebabs.',
    lat: 26.4551,
    lng: 87.2718,
    imageUrl: '/src/assets/images/nepali_handi_biryani_1797693065732.jpg',
    accentTheme: 'amber',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    openTime: '11:30',
    closeTime: '22:30',
    status: 'approved' as const,
    deal: {
      id: 'demo-deal-6',
      title: '2-for-1 Handi Biryani Mains',
      shortLabel: '2-for-1 Biryani',
      description:
        'Order any regular Chicken, Mutton, or Paneer Terracotta Handi Biryani (served with cooling cucumber raita and mirchi salan) and get a second handi free.',
      exclusions: 'Dine-in only. Family-size matkas, lassi, and tandoori breads billed separately.',
      allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      validHoursStart: '12:00',
      validHoursEnd: '22:00',
      cooldownDays: 60,
    },
  },
  {
    id: 'demo-rest-7',
    name: 'Koshi Mithila Rasoi',
    cuisine: 'Maithili & Indian',
    neighborhood: 'Traffic Chowk, Biratnagar',
    address: 'Traffic Chowk, Koshi Highway, Biratnagar 56613, Nepal',
    description:
      'Vibrant regional dining hall celebrating Terai and Mithila culinary traditions with crispy Taruwa fritters, slow-simmered Dal Tadka, smoked baingan bharta, and festive thali platters.',
    lat: 26.4622,
    lng: 87.2775,
    imageUrl: '',
    accentTheme: 'indigo',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    openTime: '11:00',
    closeTime: '22:00',
    status: 'approved' as const,
    deal: {
      id: 'demo-deal-7',
      title: '2-for-1 Mithila Special Thalis',
      shortLabel: '2-for-1 Thali',
      description:
        'Order any Royal Veg Mithila Thali or Homestyle Fish Curry Thali and enjoy a second complete thali complimentary.',
      exclusions: 'Dine-in only. Sweets counter items and packaged mango pickles excluded. Once every 60 days per member.',
      allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      validHoursStart: '11:30',
      validHoursEnd: '21:30',
      cooldownDays: 60,
    },
  },
  {
    id: 'demo-rest-8',
    name: 'Boudha Laphing & Tea',
    cuisine: 'Momo & Tibetan',
    neighborhood: 'Boudhanath, Kathmandu',
    address: 'Stupa Circumambulation Ring, Boudha, Kathmandu, Nepal',
    description:
      'Cozy rooftop tea house steps from Boudhanath Stupa serving handmade spicy yellow laphing, comforting Tibetan thenthuk noodle soup, beef shapta, and warm butter tea.',
    lat: 27.7215,
    lng: 85.362,
    imageUrl: '',
    accentTheme: 'slate',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    openTime: '09:00',
    closeTime: '20:30',
    status: 'pending' as const,
    deal: {
      id: 'demo-deal-8',
      title: '2-for-1 Thenthuk & Shapta Bowls',
      shortLabel: '2-for-1 Bowls',
      description:
        'Order any steaming hand-pulled Thenthuk or Thukpa bowl and receive a second noodle soup bowl of equal or lesser value free.',
      exclusions: 'Dine-in rooftop seating only. Tibetan butter tea and pastries excluded.',
      allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      validHoursStart: '10:00',
      validHoursEnd: '20:00',
      cooldownDays: 30,
    },
  },
];

export const seedNepalCatalog = db.transaction((ownerUserId: string) => {
  const now = new Date().toISOString();

  // Ensure owner record exists (no usable password login on catalog placeholder row)
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, password_hash, display_name, role, subscription_status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, 'partner', 'inactive', ?, ?)`
  ).run(ownerUserId, ownerUserId === 'catalog-partner' ? 'partner-catalog@tablepass.local' : `${ownerUserId}@tablepass.local`, 'TablePass Partner', now, now);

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

// Idempotently populate the 8 Nepal restaurants on first boot so the catalog is ready immediately
const existingCount = (db.prepare('SELECT COUNT(*) as cnt FROM restaurants').get() as { cnt: number }).cnt;
if (existingCount === 0) {
  seedNepalCatalog('catalog-partner');
}
