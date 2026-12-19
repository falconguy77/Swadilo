import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, CheckCircle2, Timer, ArrowRight, Ticket, CreditCard, AlertCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { evaluateCooldown, formatDateTime, formatShortDate, toDateSafe } from '../lib/timeUtils';
import type { CooldownLock, Redemption } from '../types';

export function HistoryPage() {
  const { user, profile, authReady, openAuthModal, startCheckout, openBillingPortal } = useAuth();
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [cooldowns, setCooldowns] = useState<Map<string, CooldownLock>>(new Map());
  const [loading, setLoading] = useState(true);
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingError, setBillingError] = useState('');

  const uid = user?.id ?? null;

  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      setRedemptions([]);
      setCooldowns(new Map());
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function loadHistory() {
      setLoading(true);
      try {
        const res = await api.getMyRedemptions();
        if (!cancelled) {
          const cdMap = new Map<string, CooldownLock>();
          res.cooldowns.forEach((lock) => cdMap.set(lock.dealId, lock));
          setRedemptions(res.redemptions);
          setCooldowns(cdMap);
        }
      } catch {
        if (!cancelled) {
          setRedemptions([]);
          setCooldowns(new Map());
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [authReady, uid]);

  const handleBilling = async () => {
    if (!profile) return;
    setBillingError('');
    setBillingBusy(true);
    try {
      if (profile.hasStripeCustomer) {
        await openBillingPortal();
      } else {
        await startCheckout('monthly');
      }
    } catch (err) {
      setBillingError(err instanceof Error ? err.message : 'Unable to open Stripe billing.');
    } finally {
      setBillingBusy(false);
    }
  };

  if (!authReady || loading) {
    return (
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-4 animate-pulse">
        <div className="h-8 w-48 bg-gray-200 rounded" />
        <div className="h-28 bg-gray-200 rounded-2xl" />
        <div className="h-28 bg-gray-200 rounded-2xl" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#F0FDF9] text-[#0F766E] mx-auto flex items-center justify-center">
          <Clock className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#111315]">Your Redemption History</h1>
        <p className="text-sm text-[#5B6168]">
          Sign in to view past verified meals, active 15-minute passes, and cooldown countdowns.
        </p>
        <button
          type="button"
          onClick={openAuthModal}
          className="min-h-[46px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer"
        >
          Sign In
        </button>
      </main>
    );
  }

  const verifiedCount = redemptions.filter((r) => r.status === 'redeemed').length;
  const activeCooldownCount = Array.from(cooldowns.values()).filter(
    (c) => evaluateCooldown(c.nextEligibleAt).inCooldown
  ).length;

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pb-12 space-y-8">
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-gray-200">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#5B6168]">Member Activity</p>
          <h1 className="text-3xl font-bold text-[#111315] tracking-tight">
            Redemptions &amp; Cooldowns
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-sm">
          <div>
            <div className="text-xs text-[#5B6168]">Verified Deals</div>
            <div className="text-2xl font-bold text-[#111315] tabular-nums">{verifiedCount}</div>
          </div>
          <div className="w-px h-9 bg-gray-200" />
          <div>
            <div className="text-xs text-[#5B6168]">Active Cooldowns</div>
            <div className="text-2xl font-bold text-[#0F766E] tabular-nums">
              {activeCooldownCount}
            </div>
          </div>
          <button
            type="button"
            disabled={billingBusy}
            onClick={() => void handleBilling()}
            className="min-h-[42px] px-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-[#111315] flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <CreditCard className="w-3.5 h-3.5 text-[#0F766E]" />
            {billingBusy
              ? 'Opening...'
              : profile?.hasStripeCustomer
                ? 'Manage Billing'
                : 'Subscribe'}
          </button>
        </div>
      </section>

      {billingError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{billingError}</span>
        </div>
      )}

      {redemptions.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-gray-100 text-[#5B6168] mx-auto flex items-center justify-center">
            <Ticket className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-bold text-[#111315]">No redemptions yet</h2>
          <p className="text-sm text-[#5B6168]">
            Browse neighborhood restaurants and tap &ldquo;Redeem Deal&rdquo; when dining out.
          </p>
          <Link
            to="/"
            className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors"
          >
            Explore Deals
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <section className="space-y-3">
          {redemptions.map((item) => {
            const expDate = toDateSafe(item.expiresAt);
            const isExpired =
              item.status === 'expired' ||
              (item.status === 'pending' && expDate !== null && expDate.getTime() <= Date.now());
            const isActivePending = item.status === 'pending' && !isExpired;
            const lock = cooldowns.get(item.dealId);
            const cdInfo = evaluateCooldown(lock?.nextEligibleAt);

            return (
              <div
                key={item.id}
                className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center flex-wrap gap-x-2 text-xs text-[#5B6168]">
                    {item.status === 'redeemed' ? (
                      <span className="text-[#0F766E] font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Verified &amp; Redeemed
                      </span>
                    ) : isActivePending ? (
                      <span className="text-amber-800 font-semibold inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        Active Pass
                      </span>
                    ) : (
                      <span>Expired Unused</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-code text-[#111315] font-semibold">{item.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(item.redeemedAt || item.createdAt)}</span>
                  </div>

                  <h2 className="text-lg font-bold text-[#111315] truncate">{item.restaurantName}</h2>
                  <p className="text-sm text-[#5B6168]">{item.dealTitle}</p>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0 pt-3 md:pt-0 border-t md:border-t-0 border-gray-100">
                  {item.status === 'redeemed' && lock && (
                    <div className="text-xs text-left sm:text-right">
                      {cdInfo.inCooldown ? (
                        <>
                          <div className="font-semibold text-amber-800 flex items-center sm:justify-end gap-1">
                            <Timer className="w-3.5 h-3.5" />
                            <span className="tabular-nums">
                              {cdInfo.remainingDays > 0
                                ? `${cdInfo.remainingDays}d ${cdInfo.remainingHours}h`
                                : `${cdInfo.remainingHours}h`}{' '}
                              cooldown left
                            </span>
                          </div>
                          <div className="text-[#5B6168]">
                            Eligible {formatShortDate(cdInfo.nextEligibleDate)}
                          </div>
                        </>
                      ) : (
                        <div className="font-semibold text-[#0F766E]">Cooldown complete — Ready again</div>
                      )}
                    </div>
                  )}

                  <Link
                    to={`/deal/${item.dealId}`}
                    className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                      isActivePending
                        ? 'bg-[#0F766E] text-white hover:bg-[#0D645D]'
                        : 'border border-gray-200 text-[#111315] hover:bg-gray-50'
                    }`}
                  >
                    {isActivePending ? 'Open Live Pass' : 'View Deal'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </main>
  );
}
