import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Store,
  QrCode,
  Plus,
  PauseCircle,
  PlayCircle,
  Pencil,
  Trash2,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Clock,
  X,
  ShieldAlert,
} from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, formatDaysSummary, toDateSafe } from '../lib/timeUtils';
import {
  CITY_DEFAULT_COORDS,
  CUISINES,
  DAYS_OF_WEEK,
  FIELD_LIMITS,
  NEPAL_CITIES,
  type CuisineType,
  type DayOfWeek,
  type Deal,
  type NepalCity,
  type Redemption,
  type Restaurant,
} from '../types';

interface DealFormState {
  id?: string;
  title: string;
  shortLabel: string;
  description: string;
  exclusions: string;
  allowedDays: DayOfWeek[];
  validHoursStart: string;
  validHoursEnd: string;
  cooldownDays: number;
  isActive: boolean;
}

const DEFAULT_DEAL_FORM: DealFormState = {
  title: '',
  shortLabel: '2-for-1 Mains',
  description: '',
  exclusions: 'Dine-in only. Beverages and specials excluded. One voucher per table.',
  allowedDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  validHoursStart: '12:00',
  validHoursEnd: '22:00',
  cooldownDays: 90,
  isActive: true,
};

export function PartnerPortal() {
  const { user, authReady, isAdmin, isPartner, openAuthModal } = useAuth();

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRestId, setSelectedRestId] = useState<string>('');
  const [deals, setDeals] = useState<Deal[]>([]);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbiddenMsg, setForbiddenMsg] = useState('');
  const [actionError, setActionError] = useState('');

  const [activeTab, setActiveTab] = useState<'verify' | 'deals'>('verify');

  // Verify / Redeem State
  const [codeInput, setCodeInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    type: 'success' | 'error';
    title: string;
    detail: string;
  } | null>(null);

  // Deal Modal State
  const [dealModalOpen, setDealModalOpen] = useState(false);
  const [dealForm, setDealForm] = useState<DealFormState>(DEFAULT_DEAL_FORM);
  const [savingDeal, setSavingDeal] = useState(false);
  const [dealFormError, setDealFormError] = useState('');

  // Register Restaurant Modal State
  const [restModalOpen, setRestModalOpen] = useState(false);
  const [savingRest, setSavingRest] = useState(false);
  const [restFormError, setRestFormError] = useState('');
  const [restForm, setRestForm] = useState({
    name: '',
    cuisine: 'Nepali' as CuisineType,
    city: 'Kathmandu' as NepalCity,
    neighborhood: 'Thamel',
    address: '',
    description: '',
    lat: String(CITY_DEFAULT_COORDS.Kathmandu.lat),
    lng: String(CITY_DEFAULT_COORDS.Kathmandu.lng),
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as DayOfWeek[],
    openTime: '11:00',
    closeTime: '22:00',
  });

  const uid = user?.id ?? null;

  const loadPartnerData = useCallback(async () => {
    if (!uid) {
      setRestaurants([]);
      setDeals([]);
      setRedemptions([]);
      setForbiddenMsg('');
      setLoading(false);
      return;
    }

    setLoading(true);
    setForbiddenMsg('');
    try {
      const res = await api.getPartnerOverview();
      setRestaurants(res.restaurants);
      setDeals(res.deals);
      setRedemptions(res.redemptions);

      setSelectedRestId((prev) => {
        if (prev && res.restaurants.some((r) => r.id === prev)) return prev;
        return res.restaurants[0]?.id || '';
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setForbiddenMsg(err.message || 'Partner or administrator role required.');
      } else {
        setActionError(err instanceof Error ? err.message : 'Unable to load partner portal.');
      }
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    if (!authReady) return;
    void loadPartnerData();
  }, [authReady, loadPartnerData]);

  const selectedRestaurant = useMemo(
    () => restaurants.find((r) => r.id === selectedRestId) || null,
    [restaurants, selectedRestId]
  );

  const venueDeals = useMemo(
    () => deals.filter((d) => d.restaurantId === selectedRestId),
    [deals, selectedRestId]
  );

  const venueRedemptions = useMemo(
    () => redemptions.filter((r) => r.restaurantId === selectedRestId),
    [redemptions, selectedRestId]
  );

  // Monthly Redemption Counter (current calendar month, verified redemptions)
  const metrics = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const verifiedAll = venueRedemptions.filter((r) => r.status === 'redeemed');
    const verifiedThisMonth = verifiedAll.filter((r) => {
      const dt = toDateSafe(r.redeemedAt || r.createdAt);
      return dt ? dt.getTime() >= monthStart : false;
    });
    const activeDealsCount = venueDeals.filter((d) => d.isActive).length;

    return {
      monthlyCount: verifiedThisMonth.length,
      allTimeCount: verifiedAll.length,
      activeDealsCount,
    };
  }, [venueRedemptions, venueDeals]);

  // Verify & Redeem Customer 6-Char Code or QR Payload via Atomic SQLite Transaction
  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedRestaurant) return;

    const trimmed = codeInput.trim();
    if (!trimmed) return;

    setVerifying(true);
    setVerifyResult(null);

    try {
      const res = await api.verifyRedemption(trimmed, selectedRestaurant.id);
      setVerifyResult({
        type: 'success',
        title: `Verified: ${res.redemption.dealTitle}`,
        detail: `Redeemed for ${res.redemption.userDisplayName} (Code ${res.redemption.code}). ${res.cooldownDays}-day cooldown lock applied.`,
      });
      setCodeInput('');
      await loadPartnerData();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Verification rejected.';
      setVerifyResult({
        type: 'error',
        title: 'Verification rejected',
        detail: message,
      });
    } finally {
      setVerifying(false);
    }
  };

  // Deal Create / Update
  const openNewDealModal = () => {
    setDealForm(DEFAULT_DEAL_FORM);
    setDealFormError('');
    setDealModalOpen(true);
  };

  const openEditDealModal = (deal: Deal) => {
    setDealForm({
      id: deal.id,
      title: deal.title,
      shortLabel: deal.shortLabel,
      description: deal.description,
      exclusions: deal.exclusions,
      allowedDays: [...deal.allowedDays],
      validHoursStart: deal.validHoursStart,
      validHoursEnd: deal.validHoursEnd,
      cooldownDays: deal.cooldownDays,
      isActive: deal.isActive,
    });
    setDealFormError('');
    setDealModalOpen(true);
  };

  const toggleDealDay = (day: DayOfWeek) => {
    setDealForm((prev) => {
      const exists = prev.allowedDays.includes(day);
      if (exists && prev.allowedDays.length === 1) return prev;
      return {
        ...prev,
        allowedDays: exists
          ? prev.allowedDays.filter((d) => d !== day)
          : [...prev.allowedDays, day],
      };
    });
  };

  const handleSaveDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedRestaurant) return;

    const title = dealForm.title.trim().slice(0, FIELD_LIMITS.dealTitleMax);
    const shortLabel = dealForm.shortLabel.trim().slice(0, FIELD_LIMITS.shortLabelMax);
    const description = dealForm.description.trim().slice(0, FIELD_LIMITS.descriptionMax);
    const exclusions = dealForm.exclusions.trim().slice(0, FIELD_LIMITS.exclusionsMax);
    const cooldownDays = Math.min(
      FIELD_LIMITS.cooldownMax,
      Math.max(FIELD_LIMITS.cooldownMin, Math.round(Number(dealForm.cooldownDays) || 90))
    );

    if (title.length < 3 || shortLabel.length < 2 || description.length < 10 || exclusions.length < 3) {
      setDealFormError('Please fill out all deal fields (description must be at least 10 characters).');
      return;
    }

    setSavingDeal(true);
    setDealFormError('');

    try {
      if (dealForm.id) {
        await api.updatePartnerDeal(dealForm.id, {
          title,
          shortLabel,
          description,
          exclusions,
          allowedDays: dealForm.allowedDays,
          validHoursStart: dealForm.validHoursStart,
          validHoursEnd: dealForm.validHoursEnd,
          cooldownDays,
          isActive: dealForm.isActive,
        });
      } else {
        await api.createPartnerDeal({
          restaurantId: selectedRestaurant.id,
          title,
          shortLabel,
          description,
          exclusions,
          allowedDays: dealForm.allowedDays,
          validHoursStart: dealForm.validHoursStart,
          validHoursEnd: dealForm.validHoursEnd,
          cooldownDays,
          isActive: dealForm.isActive,
        });
      }

      setDealModalOpen(false);
      await loadPartnerData();
    } catch (err) {
      setDealFormError(err instanceof Error ? err.message : 'Unable to save deal.');
    } finally {
      setSavingDeal(false);
    }
  };

  const handleToggleDealPause = async (deal: Deal) => {
    setActionError('');
    try {
      await api.updatePartnerDeal(deal.id, { isActive: !deal.isActive });
      await loadPartnerData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update deal status.');
    }
  };

  const handleDeleteDeal = async (dealId: string) => {
    setActionError('');
    try {
      await api.deletePartnerDeal(dealId);
      await loadPartnerData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete deal.');
    }
  };

  // Register a New Restaurant (submits as 'pending' for Admin approval)
  const handleRegisterRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const name = restForm.name.trim().slice(0, FIELD_LIMITS.restaurantNameMax);
    const rawArea = restForm.neighborhood.trim();
    const combinedNeighborhood = (
      rawArea.toLowerCase().includes(restForm.city.toLowerCase())
        ? rawArea
        : `${rawArea}, ${restForm.city}`
    ).slice(0, FIELD_LIMITS.neighborhoodMax);
    const address = restForm.address.trim().slice(0, FIELD_LIMITS.addressMax);
    const description = restForm.description.trim().slice(0, FIELD_LIMITS.descriptionMax);
    const lat = Number.parseFloat(restForm.lat);
    const lng = Number.parseFloat(restForm.lng);

    if (
      name.length < 2 ||
      combinedNeighborhood.length < 2 ||
      address.length < 5 ||
      description.length < 10 ||
      Number.isNaN(lat) ||
      Number.isNaN(lng)
    ) {
      setRestFormError('Please complete all fields with valid coordinates.');
      return;
    }

    setSavingRest(true);
    setRestFormError('');

    try {
      const res = await api.createPartnerRestaurant({
        name,
        cuisine: restForm.cuisine,
        neighborhood: combinedNeighborhood,
        address,
        description,
        lat,
        lng,
        openDays: restForm.openDays,
        openTime: restForm.openTime,
        closeTime: restForm.closeTime,
      });

      setRestModalOpen(false);
      setRestForm({
        name: '',
        cuisine: 'Nepali',
        city: 'Kathmandu',
        neighborhood: 'Thamel',
        address: '',
        description: '',
        lat: String(CITY_DEFAULT_COORDS.Kathmandu.lat),
        lng: String(CITY_DEFAULT_COORDS.Kathmandu.lng),
        openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        openTime: '11:00',
        closeTime: '22:00',
      });
      await loadPartnerData();
      setSelectedRestId(res.restaurant.id);
    } catch (err) {
      setRestFormError(err instanceof Error ? err.message : 'Unable to register restaurant.');
    } finally {
      setSavingRest(false);
    }
  };

  if (!authReady || loading) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-4 animate-pulse">
        <div className="h-8 w-56 bg-gray-200 rounded" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-24 bg-gray-200 rounded-2xl" />
          <div className="h-24 bg-gray-200 rounded-2xl" />
          <div className="h-24 bg-gray-200 rounded-2xl" />
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#F0FDF9] text-[#0F766E] mx-auto flex items-center justify-center">
          <Store className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#111315]">Restaurant Partner Portal</h1>
        <p className="text-sm text-[#5B6168] leading-relaxed">
          Sign in with a partner or administrator account to manage dining deals, verify customer 6-character codes or QR vouchers, and track monthly redemptions.
        </p>
        <button
          type="button"
          onClick={openAuthModal}
          className="min-h-[46px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer"
        >
          Partner Sign In
        </button>
      </main>
    );
  }

  if (!isPartner || forbiddenMsg) {
    return (
      <main className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 mx-auto flex items-center justify-center">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#111315]">Partner Access Required</h1>
        <p className="text-sm text-[#5B6168] leading-relaxed">
          Signed in as <span className="font-semibold text-[#111315]">{user.email}</span> ({user.role} account). Create a Restaurant Partner account to submit venues, publish offers, and verify customer vouchers.
        </p>
        {forbiddenMsg && <p className="text-xs text-rose-700">{forbiddenMsg}</p>}
      </main>
    );
  }

  const currentMonthLabel = new Date().toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pb-12 space-y-6">
      {/* Header & Venue Selector */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-gray-200">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#5B6168]">
            Restaurant Partner Portal {isAdmin ? '· Admin Mode' : ''}
          </p>
          <h1 className="text-3xl font-bold text-[#111315] tracking-tight">
            {selectedRestaurant ? selectedRestaurant.name : 'Manage Your Venue'}
          </h1>
          {selectedRestaurant && (
            <p className="text-xs text-[#5B6168]">
              {selectedRestaurant.cuisine} · {selectedRestaurant.neighborhood} · Status:{' '}
              <span
                className={`font-semibold ${
                  selectedRestaurant.status === 'approved'
                    ? 'text-[#0F766E]'
                    : selectedRestaurant.status === 'pending'
                      ? 'text-amber-700'
                      : 'text-rose-700'
                }`}
              >
                {selectedRestaurant.status === 'approved'
                  ? 'Approved & Live'
                  : selectedRestaurant.status === 'pending'
                    ? 'Pending Admin Approval'
                    : 'Rejected'}
              </span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {restaurants.length > 0 && (
            <select
              aria-label="Select restaurant"
              value={selectedRestId}
              onChange={(e) => {
                setSelectedRestId(e.target.value);
                setVerifyResult(null);
              }}
              className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 bg-white text-sm font-medium text-[#111315] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.status})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => {
              setRestFormError('');
              setRestModalOpen(true);
            }}
            className="min-h-[44px] px-4 rounded-xl bg-[#111315] hover:bg-[#24282C] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Register Restaurant
          </button>
        </div>
      </section>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError('')}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {!selectedRestaurant ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-10 text-center max-w-xl mx-auto space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F0FDF9] text-[#0F766E] mx-auto flex items-center justify-center">
            <Store className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-[#111315]">Register your restaurant</h2>
          <p className="text-sm text-[#5B6168] leading-relaxed">
            Submit your restaurant listing for quick approval, then publish 2-for-1 deals and verify diner vouchers at the table.
          </p>
          <button
            type="button"
            onClick={() => setRestModalOpen(true)}
            className="min-h-[46px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer"
          >
            Add Your Restaurant
          </button>
        </div>
      ) : (
        <>
          {/* KPI Strip: Monthly Redemption Counter */}
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-1">
              <div className="text-xs font-medium text-[#5B6168]">
                Verified Redemptions · {currentMonthLabel}
              </div>
              <div className="text-3xl font-bold text-[#0F766E] tabular-nums">
                {metrics.monthlyCount}
              </div>
            </div>
            <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-1">
              <div className="text-xs font-medium text-[#5B6168]">All-Time Verified</div>
              <div className="text-3xl font-bold text-[#111315] tabular-nums">
                {metrics.allTimeCount}
              </div>
            </div>
            <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-1">
              <div className="text-xs font-medium text-[#5B6168]">Active Deals</div>
              <div className="text-3xl font-bold text-[#111315] tabular-nums">
                {metrics.activeDealsCount}{' '}
                <span className="text-sm font-normal text-[#5B6168]">
                  / {venueDeals.length} total
                </span>
              </div>
            </div>
          </section>

          {/* Portal Tab Navigation */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="inline-flex items-center p-1 bg-gray-100 rounded-xl border border-gray-200/70">
              <button
                type="button"
                onClick={() => setActiveTab('verify')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'verify'
                    ? 'bg-white text-[#111315] shadow-xs'
                    : 'text-[#5B6168] hover:text-[#111315]'
                }`}
              >
                <QrCode className="w-4 h-4" />
                Verify &amp; Redeem Code
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('deals')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'deals'
                    ? 'bg-white text-[#111315] shadow-xs'
                    : 'text-[#5B6168] hover:text-[#111315]'
                }`}
              >
                <Store className="w-4 h-4" />
                Manage Deals ({venueDeals.length})
              </button>
            </div>

            {activeTab === 'deals' && (
              <button
                type="button"
                onClick={openNewDealModal}
                className="min-h-[42px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D645D] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create Deal
              </button>
            )}
          </div>

          {activeTab === 'verify' ? (
            /* Staff Verify / Redeem Screen */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-6 bg-white border border-gray-200 rounded-2xl p-6 space-y-5">
                <div className="space-y-1">
                  <h2 className="text-xl font-bold text-[#111315]">Verify Customer Voucher</h2>
                  <p className="text-sm text-[#5B6168]">
                    Enter the diner&apos;s 6-character backup code or paste a scanned QR payload. Our server enforces single-use, subscription status, and cooldown rules inside an atomic database transaction.
                  </p>
                </div>

                <form onSubmit={handleVerifyCode} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="staff-verify-input"
                      className="block text-xs font-semibold text-[#111315]"
                    >
                      6-Character Code or QR Payload
                    </label>
                    <input
                      id="staff-verify-input"
                      type="text"
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value)}
                      placeholder="e.g. K7M4P2 or TABLEPASS:CODE:..."
                      className="w-full min-h-[50px] px-4 rounded-xl border border-gray-300 font-mono-code text-base tracking-wider uppercase placeholder:normal-case placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-transparent"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={verifying || !codeInput.trim()}
                    className="w-full min-h-[48px] rounded-xl bg-[#0F766E] hover:bg-[#0D645D] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {verifying ? 'Verifying Voucher...' : 'Verify & Redeem Now'}
                  </button>
                </form>

                {verifyResult && (
                  <div
                    className={`p-4 rounded-xl border flex items-start gap-3 ${
                      verifyResult.type === 'success'
                        ? 'bg-[#F0FDF9] border-[#0F766E]/30 text-[#0F766E]'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    {verifyResult.type === 'success' ? (
                      <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#0F766E]" />
                    ) : (
                      <XCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
                    )}
                    <div className="space-y-0.5">
                      <div className="text-sm font-bold">{verifyResult.title}</div>
                      <p className="text-xs leading-relaxed opacity-90">{verifyResult.detail}</p>
                    </div>
                  </div>
                )}
              </section>

              {/* Recent Venue Redemptions Log */}
              <section className="lg:col-span-6 bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-[#111315]">Recent Venue Activity</h2>
                  <span className="text-xs text-[#5B6168] tabular-nums">
                    {venueRedemptions.length} records
                  </span>
                </div>

                {venueRedemptions.length === 0 ? (
                  <p className="text-sm text-[#5B6168] py-6 text-center">
                    No customer vouchers have been generated for {selectedRestaurant.name} yet.
                  </p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {venueRedemptions.slice(0, 12).map((item) => {
                      const expDate = toDateSafe(item.expiresAt);
                      const expired =
                        item.status === 'expired' ||
                        (item.status === 'pending' && expDate !== null && expDate.getTime() <= Date.now());
                      return (
                        <div
                          key={item.id}
                          className="py-3.5 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="font-semibold text-[#111315] truncate">
                              {item.dealTitle}
                            </div>
                            <div className="text-xs text-[#5B6168]">
                              {item.userDisplayName} ·{' '}
                              <span className="font-mono-code font-semibold text-[#111315]">
                                {item.code}
                              </span>{' '}
                              · {formatDateTime(item.redeemedAt || item.createdAt)}
                            </div>
                          </div>
                          <div className="text-xs font-semibold shrink-0">
                            {item.status === 'redeemed' ? (
                              <span className="text-[#0F766E]">Redeemed</span>
                            ) : expired ? (
                              <span className="text-[#5B6168]">Expired</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setCodeInput(item.code)}
                                className="text-amber-800 hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5" />
                                Fill Code
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* Deals Manager */
            <section className="space-y-4">
              {venueDeals.length === 0 ? (
                <div className="bg-white border border-gray-200 rounded-2xl p-10 text-center space-y-3">
                  <h2 className="text-lg font-bold text-[#111315]">No deals created yet</h2>
                  <p className="text-sm text-[#5B6168]">
                    Create your first dining offer (e.g. &ldquo;2-for-1 Signature Mains&rdquo;) with custom days, hours, and cooldown period.
                  </p>
                  <button
                    type="button"
                    onClick={openNewDealModal}
                    className="min-h-[44px] px-5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer"
                  >
                    Create First Deal
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {venueDeals.map((deal) => (
                    <div
                      key={deal.id}
                      className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`font-semibold ${
                              deal.isActive ? 'text-[#0F766E]' : 'text-amber-700'
                            }`}
                          >
                            {deal.isActive ? 'Active' : 'Paused'} · {deal.shortLabel}
                          </span>
                          <span className="text-[#5B6168] tabular-nums">
                            {deal.cooldownDays}-day cooldown
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-[#111315]">{deal.title}</h3>
                        <p className="text-sm text-[#5B6168] leading-relaxed">{deal.description}</p>
                        <div className="text-xs text-[#5B6168] pt-1 space-y-0.5">
                          <div>
                            Valid: {formatDaysSummary(deal.allowedDays)} · {deal.validHoursStart}–
                            {deal.validHoursEnd}
                          </div>
                          <div className="truncate">Exclusions: {deal.exclusions}</div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleDealPause(deal)}
                          className="min-h-[38px] px-3 rounded-lg border border-gray-200 hover:bg-gray-50 text-xs font-semibold text-[#111315] flex items-center gap-1.5 cursor-pointer"
                        >
                          {deal.isActive ? (
                            <>
                              <PauseCircle className="w-4 h-4 text-amber-700" />
                              Pause
                            </>
                          ) : (
                            <>
                              <PlayCircle className="w-4 h-4 text-[#0F766E]" />
                              Resume
                            </>
                          )}
                        </button>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditDealModal(deal)}
                            className="min-h-[38px] px-3 rounded-lg border border-gray-200 hover:bg-gray-50 text-xs font-semibold text-[#111315] flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDeal(deal.id)}
                            aria-label={`Delete ${deal.title}`}
                            className="min-h-[38px] min-w-[38px] rounded-lg border border-gray-200 hover:bg-rose-50 hover:border-rose-200 text-rose-700 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Create / Edit Deal Modal */}
      {dealModalOpen && selectedRestaurant && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-gray-200 p-6 space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-[#111315]">
                {dealForm.id ? 'Edit Dining Deal' : 'Create Dining Deal'}
              </h2>
              <button
                type="button"
                onClick={() => setDealModalOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#5B6168] hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {dealFormError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {dealFormError}
              </div>
            )}

            <form onSubmit={handleSaveDeal} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Deal Title</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={FIELD_LIMITS.dealTitleMax}
                    value={dealForm.title}
                    onChange={(e) => setDealForm({ ...dealForm, title: e.target.value })}
                    placeholder="2-for-1 Jhol Momo"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Map Pin Label</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={FIELD_LIMITS.shortLabelMax}
                    value={dealForm.shortLabel}
                    onChange={(e) => setDealForm({ ...dealForm, shortLabel: e.target.value })}
                    placeholder="2-for-1 Mains"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#111315]">Offer Description</label>
                <textarea
                  required
                  rows={2}
                  minLength={10}
                  maxLength={FIELD_LIMITS.descriptionMax}
                  value={dealForm.description}
                  onChange={(e) => setDealForm({ ...dealForm, description: e.target.value })}
                  placeholder="Order any main dish and receive a second main of equal or lesser value complimentary."
                  className="w-full p-3.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#111315]">
                  Terms &amp; Exclusions
                </label>
                <textarea
                  required
                  rows={2}
                  minLength={3}
                  maxLength={FIELD_LIMITS.exclusionsMax}
                  value={dealForm.exclusions}
                  onChange={(e) => setDealForm({ ...dealForm, exclusions: e.target.value })}
                  className="w-full p-3.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[#111315]">Allowed Days</span>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS_OF_WEEK.map((day) => {
                    const active = dealForm.allowedDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDealDay(day)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white text-[#5B6168] border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Start Time</label>
                  <input
                    type="time"
                    required
                    value={dealForm.validHoursStart}
                    onChange={(e) => setDealForm({ ...dealForm, validHoursStart: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">End Time</label>
                  <input
                    type="time"
                    required
                    value={dealForm.validHoursEnd}
                    onChange={(e) => setDealForm({ ...dealForm, validHoursEnd: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Cooldown (Days)</label>
                  <input
                    type="number"
                    required
                    min={FIELD_LIMITS.cooldownMin}
                    max={FIELD_LIMITS.cooldownMax}
                    value={dealForm.cooldownDays}
                    onChange={(e) =>
                      setDealForm({ ...dealForm, cooldownDays: Number(e.target.value) })
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 text-sm tabular-nums"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingDeal}
                className="w-full min-h-[46px] rounded-xl bg-[#0F766E] hover:bg-[#0D645D] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {savingDeal ? 'Saving Deal...' : dealForm.id ? 'Save Changes' : 'Publish Deal'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Register New Restaurant Modal */}
      {restModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-gray-200 p-6 space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-[#111315]">Register New Restaurant</h2>
                <p className="text-xs text-[#5B6168]">
                  New listings enter the Admin approval queue before going live to diners.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRestModalOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#5B6168] hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {restFormError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {restFormError}
              </div>
            )}

            <form onSubmit={handleRegisterRestaurant} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Restaurant Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={FIELD_LIMITS.restaurantNameMax}
                    value={restForm.name}
                    onChange={(e) => setRestForm({ ...restForm, name: e.target.value })}
                    placeholder="Himalayan Thakali Chulo"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Cuisine</label>
                  <select
                    value={restForm.cuisine}
                    onChange={(e) =>
                      setRestForm({ ...restForm, cuisine: e.target.value as CuisineType })
                    }
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 text-sm bg-white"
                  >
                    {CUISINES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">City (Nepal)</label>
                  <select
                    value={restForm.city}
                    onChange={(e) => {
                      const nextCity = e.target.value as NepalCity;
                      const coords = CITY_DEFAULT_COORDS[nextCity];
                      setRestForm({
                        ...restForm,
                        city: nextCity,
                        lat: String(coords.lat),
                        lng: String(coords.lng),
                      });
                    }}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 text-sm bg-white"
                  >
                    {NEPAL_CITIES.map((city) => (
                      <option key={city} value={city}>
                        {city}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Area / Chowk</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={FIELD_LIMITS.neighborhoodMax}
                    value={restForm.neighborhood}
                    onChange={(e) => setRestForm({ ...restForm, neighborhood: e.target.value })}
                    placeholder="Lakeside, Thamel, Traffic Chowk..."
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#111315]">Full Address</label>
                <input
                  type="text"
                  required
                  minLength={5}
                  maxLength={FIELD_LIMITS.addressMax}
                  value={restForm.address}
                  onChange={(e) => setRestForm({ ...restForm, address: e.target.value })}
                  placeholder="Baidam Marg, Lakeside, Pokhara, Nepal"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#111315]">Description</label>
                <textarea
                  required
                  rows={2}
                  minLength={10}
                  maxLength={FIELD_LIMITS.descriptionMax}
                  value={restForm.description}
                  onChange={(e) => setRestForm({ ...restForm, description: e.target.value })}
                  placeholder="Authentic Thakali sets, momo platters, and grilled sekuwa made with local Himalayan spices."
                  className="w-full p-3.5 rounded-xl border border-gray-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Latitude</label>
                  <input
                    type="text"
                    required
                    value={restForm.lat}
                    onChange={(e) => setRestForm({ ...restForm, lat: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 text-sm font-mono-code"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Longitude</label>
                  <input
                    type="text"
                    required
                    value={restForm.lng}
                    onChange={(e) => setRestForm({ ...restForm, lng: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 text-sm font-mono-code"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Opens</label>
                  <input
                    type="time"
                    required
                    value={restForm.openTime}
                    onChange={(e) => setRestForm({ ...restForm, openTime: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#111315]">Closes</label>
                  <input
                    type="time"
                    required
                    value={restForm.closeTime}
                    onChange={(e) => setRestForm({ ...restForm, closeTime: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingRest}
                className="w-full min-h-[46px] rounded-xl bg-[#0F766E] hover:bg-[#0D645D] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {savingRest ? 'Submitting Listing...' : 'Submit for Admin Approval'}
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
