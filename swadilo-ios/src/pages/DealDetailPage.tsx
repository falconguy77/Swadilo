import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Clock,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Copy,
  Check,
  MapPin,
  ShieldAlert,
  Timer,
  Ticket,
  RefreshCw,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  buildQrPayload,
  evaluateCooldown,
  formatCountdownMs,
  formatDaysSummary,
  formatShortDate,
  isWithinSchedule,
  toDateSafe,
} from '../lib/timeUtils';
import { RestaurantArtwork } from '../components/RestaurantArtwork';
import { NeighborhoodMap } from '../components/NeighborhoodMap';
import type { CooldownLock, Deal, Redemption, Restaurant } from '../types';

export function DealDetailPage() {
  const { dealId } = useParams<{ dealId: string }>();
  const {
    user,
    profile,
    authReady,
    openAuthModal,
    startCheckout,
    openBillingPortal,
  } = useAuth();

  const [deal, setDeal] = useState<Deal | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [cooldown, setCooldown] = useState<CooldownLock | null>(null);
  const [activeVoucher, setActiveVoucher] = useState<Redemption | null>(null);
  const [loading, setLoading] = useState(true);
  const [redeeming, setRedeeming] = useState(false);
  const [refreshingVoucher, setRefreshingVoucher] = useState(false);
  const [billingBusy, setBillingBusy] = useState<'monthly' | 'annual' | 'portal' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedQr, setCopiedQr] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tick every second while an active pending voucher is displayed
  useEffect(() => {
    if (!activeVoucher || activeVoucher.status !== 'pending') return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [activeVoucher]);

  // Fetch Deal + Parent Restaurant from backend
  useEffect(() => {
    if (!dealId) return;
    let cancelled = false;

    async function loadDealAndVenue() {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await api.getDealDetail(dealId!);
        if (!cancelled) {
          setDeal(res.deal);
          setRestaurant(res.restaurant);
        }
      } catch {
        if (!cancelled) {
          setDeal(null);
          setRestaurant(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadDealAndVenue();
    return () => {
      cancelled = true;
    };
  }, [dealId]);

  // Fetch User's Cooldown Lock & Active Voucher from server
  const uid = user?.id ?? null;
  const loadUserEligibility = useCallback(async () => {
    if (!uid || !dealId) {
      setCooldown(null);
      setActiveVoucher(null);
      return;
    }

    try {
      const res = await api.getMyRedemptions();
      const dealLock = res.cooldowns.find((c) => c.dealId === dealId) || null;
      setCooldown(dealLock);

      const now = Date.now();
      const forDeal = res.redemptions.filter((r) => r.dealId === dealId);
      const validPending = forDeal.find((r) => {
        const exp = toDateSafe(r.expiresAt);
        return r.status === 'pending' && exp && exp.getTime() > now;
      });
      if (validPending) {
        setActiveVoucher(validPending);
      } else {
        setActiveVoucher((prev) => {
          if (!prev) return null;
          const updated = forDeal.find((r) => r.id === prev.id);
          return updated || null;
        });
      }
    } catch {
      // Ignore silent refresh error when unauthenticated
    }
  }, [uid, dealId]);

  useEffect(() => {
    if (!authReady) return;
    void loadUserEligibility();
  }, [authReady, loadUserEligibility]);

  // Re-check voucher status when window regains focus (after staff verifies)
  useEffect(() => {
    if (!uid || !dealId) return;
    const onFocus = () => {
      void loadUserEligibility();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [uid, dealId, loadUserEligibility]);

  const handleManualStatusRefresh = async () => {
    setRefreshingVoucher(true);
    try {
      await loadUserEligibility();
    } finally {
      setRefreshingVoucher(false);
    }
  };

  const handleRedeemDeal = async () => {
    if (!deal || !restaurant) return;
    if (!user) {
      openAuthModal();
      return;
    }

    setRedeeming(true);
    setErrorMsg('');

    try {
      const res = await api.createRedemption(deal.id);
      setActiveVoucher(res.redemption);
      setNowMs(Date.now());
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to generate redemption voucher.'
      );
    } finally {
      setRedeeming(false);
    }
  };

  const handleSubscribe = async (plan: 'monthly' | 'annual') => {
    setErrorMsg('');
    setBillingBusy(plan);
    try {
      await startCheckout(plan);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start Stripe checkout.');
    } finally {
      setBillingBusy(null);
    }
  };

  const handleManageBilling = async () => {
    setErrorMsg('');
    setBillingBusy('portal');
    try {
      await openBillingPortal();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open Stripe Customer Portal.');
    } finally {
      setBillingBusy(null);
    }
  };

  const handleCopyText = async (text: string, which: 'code' | 'qr') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedQr(true);
        setTimeout(() => setCopiedQr(false), 1800);
      }
    } catch {
      // Clipboard fallback ignored
    }
  };

  if (loading) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 animate-pulse">
        <div className="h-5 w-32 bg-gray-200 rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 aspect-[4/3] bg-gray-200 rounded-2xl" />
          <div className="lg:col-span-5 h-96 bg-gray-200 rounded-2xl" />
        </div>
      </main>
    );
  }

  if (!deal || !restaurant) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-[#111315]">Deal not found</h1>
        <p className="text-sm text-[#5B6168]">
          This dining offer may have been paused or removed by the restaurant partner.
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#111315] text-white text-sm font-semibold"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Discover
        </Link>
      </main>
    );
  }

  const venueOpenNow = isWithinSchedule(restaurant.openDays, restaurant.openTime, restaurant.closeTime);
  const dealValidNow = isWithinSchedule(deal.allowedDays, deal.validHoursStart, deal.validHoursEnd);
  const cooldownInfo = evaluateCooldown(cooldown?.nextEligibleAt);

  const voucherExpDate = activeVoucher ? toDateSafe(activeVoucher.expiresAt) : null;
  const voucherMsRemaining =
    activeVoucher && activeVoucher.status === 'pending' && voucherExpDate
      ? voucherExpDate.getTime() - nowMs
      : 0;
  const voucherExpiredLocally =
    activeVoucher?.status === 'pending' && voucherMsRemaining <= 0;

  const qrPayload = activeVoucher
    ? activeVoucher.qrToken || buildQrPayload(activeVoucher.code, activeVoucher.id)
    : '';

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-28 md:pb-14 space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-2 text-sm font-medium text-[#5B6168] hover:text-[#111315] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to neighborhood deals
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Imagery, Offer Terms & Location */}
        <div className="lg:col-span-7 space-y-6">
          <div className="aspect-[4/3] w-full rounded-2xl overflow-hidden border border-gray-200 bg-gray-100">
            <RestaurantArtwork
              imageUrl={restaurant.imageUrl}
              name={restaurant.name}
              cuisine={restaurant.cuisine}
              neighborhood={restaurant.neighborhood}
              accentTheme={restaurant.accentTheme}
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center flex-wrap gap-x-2 text-xs text-[#5B6168]">
              <span>{restaurant.cuisine}</span>
              <span aria-hidden="true">·</span>
              <span>{restaurant.neighborhood}</span>
              <span aria-hidden="true">·</span>
              <span className={venueOpenNow ? 'text-[#0F766E] font-semibold' : ''}>
                {venueOpenNow
                  ? `Open now until ${restaurant.closeTime}`
                  : `Closed · ${formatDaysSummary(restaurant.openDays)} ${restaurant.openTime}–${restaurant.closeTime}`}
              </span>
            </div>

            <h1 className="text-3xl font-bold text-[#111315] tracking-tight leading-tight">
              {restaurant.name}
            </h1>
            <p className="text-base text-[#5B6168] leading-relaxed">{restaurant.description}</p>
          </div>

          {/* Deal Rules & Exclusions */}
          <section className="bg-white border border-gray-200 rounded-2xl p-6 space-y-5">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#0F766E]">Included Offer</div>
              <h2 className="text-xl font-bold text-[#111315]">{deal.title}</h2>
              <p className="text-sm text-[#5B6168] leading-relaxed">{deal.description}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-gray-100">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#111315] flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#0F766E]" />
                  Valid Days &amp; Hours
                </div>
                <p className="text-sm text-[#5B6168]">
                  {formatDaysSummary(deal.allowedDays)} · {deal.validHoursStart}–{deal.validHoursEnd}
                </p>
                <p className="text-xs text-[#5B6168]">
                  {dealValidNow ? 'Currently inside valid redemption window' : 'Outside current valid hours'}
                </p>
              </div>

              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#111315] flex items-center gap-1.5">
                  <Timer className="w-4 h-4 text-[#0F766E]" />
                  Cooldown Rule
                </div>
                <p className="text-sm text-[#5B6168]">
                  Once every <span className="tabular-nums font-semibold text-[#111315]">{deal.cooldownDays} days</span> per member
                </p>
                <p className="text-xs text-[#5B6168]">Enforced atomically by our server</p>
              </div>
            </div>

            <div className="pt-4 border-t border-gray-100 space-y-1.5">
              <div className="text-xs font-semibold text-[#111315] flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-amber-700" />
                Exclusions &amp; House Terms
              </div>
              <p className="text-sm text-[#5B6168] leading-relaxed">{deal.exclusions}</p>
            </div>
          </section>

          {/* Venue Address & Mini Map */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <h3 className="text-base font-bold text-[#111315]">Location</h3>
                <p className="text-xs text-[#5B6168] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#0F766E]" />
                  {restaurant.address}
                </p>
              </div>
            </div>
            <NeighborhoodMap
              items={[{ restaurant, deal }]}
              selectedRestaurantId={restaurant.id}
              heightClass="h-[240px]"
              interactive={true}
            />
          </section>
        </div>

        {/* Right Column: Sticky Contiguous Redemption Module */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
          <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-5">
            <div className="space-y-1 pb-4 border-b border-gray-100">
              <div className="text-xs font-medium text-[#5B6168]">{restaurant.name}</div>
              <h2 className="text-xl font-bold text-[#111315] leading-snug">{deal.title}</h2>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Case 1: Active Voucher Verified */}
            {activeVoucher && activeVoucher.status === 'redeemed' ? (
              <div className="space-y-4 text-center py-2">
                <div className="w-12 h-12 rounded-2xl bg-[#F0FDF9] text-[#0F766E] mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-xl font-bold text-[#111315]">Deal Verified &amp; Redeemed</h3>
                  <p className="text-sm text-[#5B6168]">
                    Enjoy your meal at {restaurant.name}. Your {deal.cooldownDays}-day cooldown is now active.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F8F9FA] border border-gray-200 text-xs text-[#5B6168] space-y-1">
                  <div>
                    Code used:{' '}
                    <span className="font-mono-code font-bold text-[#111315]">{activeVoucher.code}</span>
                  </div>
                  {cooldown?.nextEligibleAt && (
                    <div>Next eligible: {formatShortDate(cooldown.nextEligibleAt)}</div>
                  )}
                </div>
                <Link
                  to="/history"
                  className="w-full min-h-[44px] rounded-xl bg-[#111315] text-white text-sm font-semibold flex items-center justify-center hover:bg-[#24282C] transition-colors"
                >
                  View Redemption History
                </Link>
              </div>
            ) : activeVoucher && activeVoucher.status === 'pending' && !voucherExpiredLocally ? (
              /* Case 2: Live Short-Lived QR Code & 6-Char Backup Code */
              <div className="space-y-5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#0F766E]">Show to your server now</span>
                  <span className="font-mono-code font-semibold text-[#111315] flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#0F766E]" />
                    Expires in {formatCountdownMs(voucherMsRemaining)}
                  </span>
                </div>

                <div className="bg-[#F8F9FA] border border-gray-200 rounded-2xl p-6 flex flex-col items-center gap-4">
                  <div className="bg-white p-4 rounded-xl border border-gray-200">
                    <QRCodeSVG
                      value={qrPayload}
                      size={184}
                      level="M"
                      bgColor="#FFFFFF"
                      fgColor="#111315"
                    />
                  </div>

                  <div className="text-center space-y-1">
                    <div className="text-xs text-[#5B6168]">6-Character Backup Code</div>
                    <div className="font-mono-code text-3xl font-bold tracking-[0.22em] text-[#111315] pl-1">
                      {activeVoucher.code}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyText(activeVoucher.code, 'code')}
                    className="min-h-[42px] px-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-[#111315] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-[#0F766E]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode ? 'Copied Code' : 'Copy Code'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(qrPayload, 'qr')}
                    className="min-h-[42px] px-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-[#111315] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedQr ? <Check className="w-3.5 h-3.5 text-[#0F766E]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedQr ? 'Copied QR' : 'Copy QR Data'}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={refreshingVoucher}
                  onClick={() => void handleManualStatusRefresh()}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-semibold text-[#111315] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingVoucher ? 'animate-spin' : ''}`} />
                  {refreshingVoucher ? 'Checking...' : 'Check Verification Status'}
                </button>

                <p className="text-xs text-[#5B6168] leading-relaxed text-center">
                  Staff will enter this code in the{' '}
                  <Link to="/partner" className="text-[#0F766E] font-semibold underline">
                    Partner Portal
                  </Link>{' '}
                  to verify and lock it atomically.
                </p>
              </div>
            ) : cooldownInfo.inCooldown ? (
              /* Case 3: In Cooldown Window */
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                  <div className="text-sm font-bold text-amber-950 flex items-center gap-2">
                    <Timer className="w-4 h-4 text-amber-700" />
                    Cooldown Active
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    You recently redeemed this deal. You can redeem again in{' '}
                    <span className="font-semibold tabular-nums">
                      {cooldownInfo.remainingDays > 0
                        ? `${cooldownInfo.remainingDays} days`
                        : `${cooldownInfo.remainingHours} hours`}
                    </span>{' '}
                    ({formatShortDate(cooldownInfo.nextEligibleDate)}).
                  </p>
                </div>
                <Link
                  to="/history"
                  className="w-full min-h-[44px] rounded-xl border border-gray-200 text-sm font-semibold text-[#111315] hover:bg-gray-50 flex items-center justify-center transition-colors"
                >
                  View Cooldown in History
                </Link>
              </div>
            ) : !user ? (
              /* Case 4: Not Signed In */
              <div className="space-y-3">
                <p className="text-sm text-[#5B6168] leading-relaxed">
                  Sign in with Google or email to generate a 15-minute QR voucher and 6-character backup code.
                </p>
                <button
                  type="button"
                  onClick={openAuthModal}
                  className="w-full min-h-[48px] rounded-xl bg-[#0F766E] hover:bg-[#0D645D] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Sign In to Redeem Deal
                </button>
              </div>
            ) : !profile?.membershipActive ? (
              /* Case 5: Active Stripe Subscription Required */
              <div className="space-y-3">
                <div className="p-4 rounded-xl bg-[#F8F9FA] border border-gray-200 space-y-1">
                  <div className="text-sm font-semibold text-[#111315]">
                    Active Membership Required
                  </div>
                  <p className="text-xs text-[#5B6168] leading-relaxed">
                    Subscribe via Stripe Checkout to unlock instant QR redemptions across Nepal. Your status activates automatically once Stripe confirms payment.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={billingBusy !== null}
                    onClick={() => void handleSubscribe('monthly')}
                    className="min-h-[46px] rounded-xl bg-[#0F766E] hover:bg-[#0D645D] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {billingBusy === 'monthly' ? 'Redirecting...' : 'Subscribe Monthly'}
                  </button>
                  <button
                    type="button"
                    disabled={billingBusy !== null}
                    onClick={() => void handleSubscribe('annual')}
                    className="min-h-[46px] rounded-xl border border-[#0F766E] text-[#0F766E] hover:bg-[#F0FDF9] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {billingBusy === 'annual' ? 'Redirecting...' : 'Subscribe Annual'}
                  </button>
                </div>
                {profile?.hasStripeCustomer && (
                  <button
                    type="button"
                    disabled={billingBusy !== null}
                    onClick={() => void handleManageBilling()}
                    className="w-full min-h-[42px] rounded-xl border border-gray-200 text-[#111315] hover:bg-gray-50 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {billingBusy === 'portal' ? 'Opening...' : 'Manage Existing Billing'}
                  </button>
                )}
              </div>
            ) : (
              /* Case 6: Ready for One-Tap Redemption */
              <div className="space-y-4">
                <div className="text-xs text-[#5B6168] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span>Membership status</span>
                    <span className="font-semibold text-[#0F766E]">Active</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Voucher validity</span>
                    <span className="font-medium text-[#111315] tabular-nums">15 minutes</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Cooldown after use</span>
                    <span className="font-medium text-[#111315] tabular-nums">
                      {deal.cooldownDays} days
                    </span>
                  </div>
                </div>

                {voucherExpiredLocally && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                    Your previous voucher expired unused. Tap below to generate a fresh code.
                  </p>
                )}

                <button
                  type="button"
                  disabled={redeeming}
                  onClick={() => void handleRedeemDeal()}
                  className="w-full min-h-[50px] rounded-xl bg-[#0F766E] hover:bg-[#0D645D] active:scale-[0.99] text-white text-sm font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Ticket className="w-4 h-4" />
                  {redeeming ? 'Generating Pass...' : 'Redeem Deal'}
                </button>

                <p className="text-[11px] text-[#5B6168] text-center">
                  Only tap when seated at {restaurant.name}. Unused codes expire automatically after 15 minutes without triggering cooldown.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
