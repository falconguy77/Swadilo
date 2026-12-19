export type UserRole = 'consumer' | 'partner' | 'admin';
export type RestaurantStatus = 'pending' | 'approved' | 'rejected';
export type RedemptionStatus = 'pending' | 'redeemed' | 'expired';

export const CUISINES = [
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
  'Bistro',
  'Thai',
] as const;

export type CuisineType = (typeof CUISINES)[number];

export const NEPAL_CITIES = [
  'Kathmandu',
  'Pokhara',
  'Biratnagar',
  'Lalitpur',
  'Chitwan',
  'Butwal',
  'Dharan',
] as const;

export type NepalCity = (typeof NEPAL_CITIES)[number];

export const CITY_DEFAULT_COORDS: Record<NepalCity, { lat: number; lng: number }> = {
  Kathmandu: { lat: 27.7172, lng: 85.324 },
  Pokhara: { lat: 28.2096, lng: 83.9856 },
  Biratnagar: { lat: 26.4525, lng: 87.2718 },
  Lalitpur: { lat: 27.6644, lng: 85.3188 },
  Chitwan: { lat: 27.6833, lng: 84.4333 },
  Butwal: { lat: 27.7006, lng: 83.4484 },
  Dharan: { lat: 26.812, lng: 87.2833 },
};

export function extractNepalCity(neighborhood: string, address = ''): string {
  const combined = `${neighborhood} ${address}`.toLowerCase();
  for (const city of NEPAL_CITIES) {
    if (combined.includes(city.toLowerCase())) {
      return city;
    }
  }
  if (
    combined.includes('patan') ||
    combined.includes('jhamsikhel') ||
    combined.includes('thamel') ||
    combined.includes('boudha')
  ) {
    return 'Kathmandu';
  }
  if (combined.includes('lakeside') || combined.includes('damside') || combined.includes('fewa')) {
    return 'Pokhara';
  }
  if (combined.includes('traffic chowk') || combined.includes('koshi') || combined.includes('jogbani')) {
    return 'Biratnagar';
  }
  return 'Other';
}

export const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export interface BillingConfigStatus {
  configured: boolean;
  monthlyAvailable: boolean;
  annualAvailable: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  hasStripeCustomer: boolean;
  subscriptionStatus: string;
  subscriptionCurrentPeriodEnd: string | null;
  membershipActive: boolean;
  createdAt: string;
}

export interface Restaurant {
  id: string;
  ownerId: string;
  name: string;
  cuisine: CuisineType;
  neighborhood: string;
  address: string;
  description: string;
  lat: number;
  lng: number;
  imageUrl: string;
  accentTheme: string;
  openDays: DayOfWeek[];
  openTime: string;
  closeTime: string;
  openingHours: string;
  status: RestaurantStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Deal {
  id: string;
  restaurantId: string;
  ownerId: string;
  restaurantName: string;
  title: string;
  shortLabel: string;
  description: string;
  exclusions: string;
  allowedDays: DayOfWeek[];
  validHoursStart: string;
  validHoursEnd: string;
  validDaysHours: string;
  cooldownDays: number;
  isActive: boolean;
  restaurantApproved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Redemption {
  id: string;
  userId: string;
  userDisplayName: string;
  dealId: string;
  dealTitle: string;
  restaurantId: string;
  restaurantName: string;
  code: string;
  qrToken: string;
  status: RedemptionStatus;
  cooldownDays: number;
  createdAt: string;
  redeemedAt: string | null;
  expiresAt: string;
  verifiedBy: string | null;
}

export interface CooldownLock {
  dealId: string;
  restaurantId: string;
  lastRedemptionId: string;
  lastRedeemedAt: string;
  cooldownDays: number;
  nextEligibleAt: string;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const FIELD_LIMITS = {
  displayNameMax: 100,
  restaurantNameMax: 100,
  neighborhoodMax: 80,
  addressMax: 180,
  descriptionMax: 500,
  exclusionsMax: 400,
  dealTitleMax: 100,
  shortLabelMax: 24,
  imageUrlMax: 300,
  cooldownMin: 1,
  cooldownMax: 365,
} as const;
