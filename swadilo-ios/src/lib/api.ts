import { auth } from './firebase';
import type {
  BillingConfigStatus,
  CooldownLock,
  CuisineType,
  DayOfWeek,
  Deal,
  Redemption,
  Restaurant,
  RestaurantStatus,
  UserProfile,
} from '../types';

// Server-issued JWT lives strictly in JS memory (never stored in localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

async function resolveBearerToken(): Promise<string | null> {
  if (inMemorySessionToken) return inMemorySessionToken;
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  requireToken = false
): Promise<T> {
  const token = await resolveBearerToken();
  if (requireToken && !token) {
    throw new ApiError('Authentication required. Please sign in.', 401);
  }

  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...options, headers });
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const errMsg =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new ApiError(errMsg, res.status);
  }

  return payload as T;
}

// Auth
export const api = {
  getBillingStatus: () => apiRequest<BillingConfigStatus>('/api/billing/status'),

  register: (body: { email: string; password: string; displayName: string; role: 'consumer' | 'partner' }) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  me: () => apiRequest<{ user: UserProfile; billing: BillingConfigStatus }>('/api/auth/me', {}, true),

  // Public Catalog
  getRestaurants: () => apiRequest<{ restaurants: Restaurant[] }>('/api/restaurants'),
  getDeals: () => apiRequest<{ deals: Deal[] }>('/api/deals'),
  getDealDetail: (dealId: string) =>
    apiRequest<{ deal: Deal; restaurant: Restaurant }>(`/api/deals/${encodeURIComponent(dealId)}`),

  // Consumer Redemptions & Cooldowns
  createRedemption: (dealId: string) =>
    apiRequest<{ redemption: Redemption }>(
      '/api/redemptions',
      { method: 'POST', body: JSON.stringify({ dealId }) },
      true
    ),

  getMyRedemptions: () =>
    apiRequest<{ redemptions: Redemption[]; cooldowns: CooldownLock[] }>(
      '/api/me/redemptions',
      {},
      true
    ),

  // Stripe Billing
  createCheckoutSession: (plan: 'monthly' | 'annual') =>
    apiRequest<{ url: string }>(
      '/api/billing/create-checkout-session',
      { method: 'POST', body: JSON.stringify({ plan }) },
      true
    ),

  createPortalSession: () =>
    apiRequest<{ url: string }>(
      '/api/billing/create-portal-session',
      { method: 'POST' },
      true
    ),

  // Partner Portal (401/403 enforced server-side)
  getPartnerOverview: () =>
    apiRequest<{ restaurants: Restaurant[]; deals: Deal[]; redemptions: Redemption[] }>(
      '/api/partner/overview',
      {},
      true
    ),

  createPartnerRestaurant: (body: {
    name: string;
    cuisine: CuisineType;
    neighborhood: string;
    address: string;
    description: string;
    lat: number;
    lng: number;
    openDays: DayOfWeek[];
    openTime: string;
    closeTime: string;
  }) =>
    apiRequest<{ restaurant: Restaurant }>(
      '/api/partner/restaurants',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),

  createPartnerDeal: (body: {
    restaurantId: string;
    title: string;
    shortLabel: string;
    description: string;
    exclusions: string;
    allowedDays: DayOfWeek[];
    validHoursStart: string;
    validHoursEnd: string;
    cooldownDays: number;
    isActive: boolean;
  }) =>
    apiRequest<{ deal: Deal }>(
      '/api/partner/deals',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),

  updatePartnerDeal: (
    dealId: string,
    body: Partial<{
      title: string;
      shortLabel: string;
      description: string;
      exclusions: string;
      allowedDays: DayOfWeek[];
      validHoursStart: string;
      validHoursEnd: string;
      cooldownDays: number;
      isActive: boolean;
    }>
  ) =>
    apiRequest<{ deal: Deal }>(
      `/api/partner/deals/${encodeURIComponent(dealId)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      true
    ),

  deletePartnerDeal: (dealId: string) =>
    apiRequest<{ deleted: boolean; paused?: boolean; message?: string }>(
      `/api/partner/deals/${encodeURIComponent(dealId)}`,
      { method: 'DELETE' },
      true
    ),

  verifyRedemption: (input: string, restaurantId?: string) =>
    apiRequest<{ redemption: Redemption; cooldownDays: number }>(
      '/api/partner/redemptions/verify',
      { method: 'POST', body: JSON.stringify({ input, restaurantId }) },
      true
    ),

  // Admin Panel (401/403 enforced server-side)
  getAdminOverview: () =>
    apiRequest<{ restaurants: Restaurant[]; users: UserProfile[]; redemptions: Redemption[] }>(
      '/api/admin/overview',
      {},
      true
    ),

  moderateRestaurant: (restaurantId: string, status: RestaurantStatus) =>
    apiRequest<{ restaurant: Restaurant }>(
      `/api/admin/restaurants/${encodeURIComponent(restaurantId)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      true
    ),

  seedNepalDemo: () =>
    apiRequest<{ restaurantsCreated: number; dealsCreated: number }>(
      '/api/admin/seed',
      { method: 'POST' },
      true
    ),
};
