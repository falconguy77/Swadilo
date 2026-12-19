import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, RefreshCw, XCircle, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function BillingSuccessPage() {
  const { user, profile, authReady, refreshProfile, openAuthModal } = useAuth();
  const [checking, setChecking] = useState(false);

  // Never activate membership from the URL — only re-read authoritative server state
  useEffect(() => {
    if (!authReady || !user) return;
    void refreshProfile();
  }, [authReady, user, refreshProfile]);

  const handleRefresh = async () => {
    setChecking(true);
    try {
      await refreshProfile();
    } finally {
      setChecking(false);
    }
  };

  const isActive = Boolean(profile?.membershipActive);

  return (
    <main className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center space-y-5">
      <div
        className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center ${
          isActive ? 'bg-[#F0FDF9] text-[#0F766E]' : 'bg-amber-50 text-amber-700'
        }`}
      >
        {isActive ? <CheckCircle2 className="w-8 h-8" /> : <Clock className="w-8 h-8" />}
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-[#111315]">
          {isActive ? 'Your TablePass Membership is Active' : 'Confirming Your Payment'}
        </h1>
        <p className="text-sm text-[#5B6168] leading-relaxed">
          {isActive
            ? 'Stripe confirmed your subscription via verified webhook. You can now redeem 2-for-1 dining deals across Kathmandu, Pokhara, and Biratnagar.'
            : 'Thank you for completing checkout. Your membership activates strictly after Stripe delivers a verified webhook confirmation to our server.'}
        </p>
      </div>

      {!user && (
        <button
          type="button"
          onClick={openAuthModal}
          className="min-h-[46px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer"
        >
          Sign In to Check Membership
        </button>
      )}

      {user && !isActive && (
        <button
          type="button"
          disabled={checking}
          onClick={() => void handleRefresh()}
          className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
          {checking ? 'Checking Status...' : 'Check Verified Status'}
        </button>
      )}

      <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
        <Link
          to="/"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#111315] text-white text-sm font-semibold hover:bg-[#24282C] transition-colors"
        >
          Browse Nepal Deals
          <ArrowRight className="w-4 h-4" />
        </Link>
        <Link
          to="/history"
          className="w-full sm:w-auto inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-[#111315] hover:bg-gray-50 transition-colors"
        >
          View Account History
        </Link>
      </div>
    </main>
  );
}

export function BillingCancelPage() {
  return (
    <main className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center space-y-5">
      <div className="w-14 h-14 rounded-2xl bg-gray-100 text-[#5B6168] mx-auto flex items-center justify-center">
        <XCircle className="w-8 h-8" />
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-[#111315]">Checkout Canceled</h1>
        <p className="text-sm text-[#5B6168] leading-relaxed">
          No charge was made. You can continue exploring Nepal restaurant deals and start your membership anytime.
        </p>
      </div>

      <Link
        to="/"
        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors"
      >
        Back to Discover
        <ArrowRight className="w-4 h-4" />
      </Link>
    </main>
  );
}
