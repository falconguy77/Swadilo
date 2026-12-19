import { useState, useRef, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Compass,
  Clock,
  Store,
  ShieldCheck,
  LogOut,
  CheckCircle2,
  XCircle,
  CreditCard,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const location = useLocation();
  const {
    user,
    profile,
    isAdmin,
    openAuthModal,
    signOut,
    startCheckout,
    openBillingPortal,
  } = useAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingError, setBillingError] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const isActive = (path: string) => {
    if (path === '/') {
      return location.pathname === '/' || location.pathname.startsWith('/deal/');
    }
    return location.pathname === path;
  };

  const firstName =
    profile?.displayName?.split(' ')[0] ||
    user?.email?.split('@')[0] ||
    'Account';

  const statusLabel = (status: string) => {
    switch (status) {
      case 'active':
        return 'Active';
      case 'trialing':
        return 'Trialing';
      case 'past_due':
        return 'Past due';
      case 'canceled':
        return 'Canceled';
      default:
        return 'Inactive';
    }
  };

  const handleBillingAction = async () => {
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

  return (
    <>
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <Link
            to="/"
            className="font-display text-xl font-bold tracking-tight text-[#111315] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] rounded-md"
          >
            TablePass
          </Link>

          {/* Zone 2: 4 concise single-line text navigation links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5B6168]"
          >
            <Link
              to="/"
              className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                isActive('/')
                  ? 'text-[#111315] border-[#0F766E]'
                  : 'border-transparent hover:text-[#111315]'
              }`}
            >
              Discover
            </Link>
            <Link
              to="/history"
              className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                isActive('/history')
                  ? 'text-[#111315] border-[#0F766E]'
                  : 'border-transparent hover:text-[#111315]'
              }`}
            >
              History
            </Link>
            <Link
              to="/partner"
              className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                isActive('/partner')
                  ? 'text-[#111315] border-[#0F766E]'
                  : 'border-transparent hover:text-[#111315]'
              }`}
            >
              Partner Portal
            </Link>
            <Link
              to="/admin"
              className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                isActive('/admin')
                  ? 'text-[#111315] border-[#0F766E]'
                  : 'border-transparent hover:text-[#111315]'
              }`}
            >
              Admin
            </Link>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="relative shrink-0" ref={menuRef}>
            {!user ? (
              <button
                type="button"
                onClick={openAuthModal}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] text-white text-sm font-medium hover:bg-[#0D645D] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] focus-visible:ring-offset-2"
              >
                Sign In
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setBillingError('');
                    setMenuOpen((prev) => !prev);
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-sm font-medium text-[#111315] hover:bg-gray-50 transition-colors whitespace-nowrap shrink-0 max-w-[160px] truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
                >
                  {firstName}
                </button>

                {menuOpen && (
                  <div className="absolute right-0 mt-2 w-72 bg-white border border-gray-200 rounded-2xl shadow-lg p-4 space-y-3 z-50">
                    <div className="space-y-0.5 pb-3 border-b border-gray-100">
                      <div className="text-sm font-semibold text-[#111315] truncate">
                        {profile?.displayName || 'TablePass Member'}
                      </div>
                      <div className="text-xs text-[#5B6168] truncate">{user.email}</div>
                      <div className="text-xs text-[#5B6168] pt-1">
                        {isAdmin ? 'Admin access' : profile?.role === 'partner' ? 'Partner account' : 'Consumer account'}
                      </div>
                    </div>

                    {profile && (
                      <div className="pb-3 border-b border-gray-100 space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <div className="text-xs font-semibold text-[#111315]">
                              Membership
                            </div>
                            <div className="text-xs text-[#5B6168] flex items-center gap-1">
                              {profile.membershipActive ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[#0F766E]" />
                                  <span className="text-[#0F766E] font-medium">
                                    {statusLabel(profile.subscriptionStatus)}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="w-3.5 h-3.5 text-[#5B6168]" />
                                  <span>{statusLabel(profile.subscriptionStatus)}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={billingBusy}
                            onClick={() => void handleBillingAction()}
                            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                              profile.hasStripeCustomer
                                ? 'bg-gray-100 text-[#111315] hover:bg-gray-200'
                                : 'bg-[#0F766E] text-white hover:bg-[#0D645D]'
                            }`}
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            {billingBusy
                              ? 'Opening...'
                              : profile.hasStripeCustomer
                                ? 'Manage'
                                : 'Subscribe'}
                          </button>
                        </div>

                        {billingError && (
                          <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2 flex items-start gap-1.5 leading-snug">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{billingError}</span>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void signOut();
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-sm font-medium text-rose-700 hover:bg-rose-50 transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      Sign Out
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      {/* Compact Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-gray-200"
      >
        <div className="grid grid-cols-4 h-14">
          <Link
            to="/"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              isActive('/') ? 'text-[#0F766E]' : 'text-[#5B6168]'
            }`}
          >
            <Compass className="w-5 h-5" />
            <span>Discover</span>
          </Link>
          <Link
            to="/history"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              isActive('/history') ? 'text-[#0F766E]' : 'text-[#5B6168]'
            }`}
          >
            <Clock className="w-5 h-5" />
            <span>History</span>
          </Link>
          <Link
            to="/partner"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              isActive('/partner') ? 'text-[#0F766E]' : 'text-[#5B6168]'
            }`}
          >
            <Store className="w-5 h-5" />
            <span>Partner</span>
          </Link>
          <Link
            to="/admin"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              isActive('/admin') ? 'text-[#0F766E]' : 'text-[#5B6168]'
            }`}
          >
            <ShieldCheck className="w-5 h-5" />
            <span>Admin</span>
          </Link>
        </div>
      </nav>
    </>
  );
}
