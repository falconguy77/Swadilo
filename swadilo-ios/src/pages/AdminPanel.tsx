import { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Database,
  CheckCircle2,
  XCircle,
  Users,
  Store,
  ScrollText,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, toDateSafe } from '../lib/timeUtils';
import type { Redemption, Restaurant, RestaurantStatus, UserProfile } from '../types';

export function AdminPanel() {
  const { user, authReady, isAdmin, openAuthModal } = useAuth();

  const [tab, setTab] = useState<'restaurants' | 'users' | 'logs'>('restaurants');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [moderatingId, setModeratingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const res = await api.getAdminOverview();
      setRestaurants(
        [...res.restaurants].sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (b.status === 'pending' && a.status !== 'pending') return 1;
          return a.name.localeCompare(b.name);
        })
      );
      setUsers(res.users);
      setRedemptions(res.redemptions);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load admin panel.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!authReady) return;
    void loadAdminData();
  }, [authReady, loadAdminData]);

  // Approve or Reject restaurant via protected admin route
  const handleModerateRestaurant = async (rest: Restaurant, newStatus: RestaurantStatus) => {
    setModeratingId(rest.id);
    setFeedback('');
    setErrorMsg('');
    try {
      await api.moderateRestaurant(rest.id, newStatus);
      setFeedback(`${rest.name} marked as ${newStatus}.`);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update restaurant status.');
    } finally {
      setModeratingId(null);
    }
  };

  const handleSeedDemo = async () => {
    if (!user || !isAdmin) return;
    setSeeding(true);
    setFeedback('');
    setErrorMsg('');
    try {
      const res = await api.seedNepalDemo();
      setFeedback(
        `Populated ${res.restaurantsCreated} Nepal restaurants across Kathmandu, Pokhara & Biratnagar (7 approved + 1 pending review) and ${res.dealsCreated} dining deals.`
      );
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to seed demo data.');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady || loading) {
    return (
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-4 animate-pulse">
        <div className="h-8 w-52 bg-gray-200 rounded" />
        <div className="h-40 bg-gray-200 rounded-2xl" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#F0FDF9] text-[#0F766E] mx-auto flex items-center justify-center">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#111315]">Admin Control Panel</h1>
        <p className="text-sm text-[#5B6168]">
          Sign in with the verified administrator account to moderate restaurant submissions, view members, and inspect redemption logs.
        </p>
        <button
          type="button"
          onClick={openAuthModal}
          className="min-h-[46px] px-6 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer"
        >
          Admin Sign In
        </button>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 mx-auto flex items-center justify-center">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#111315]">Administrator Access Required</h1>
        <p className="text-sm text-[#5B6168] leading-relaxed">
          Signed in as <span className="font-semibold text-[#111315]">{user.email}</span> ({user.role} account). Server RBAC restricts Admin endpoints to verified administrator accounts.
        </p>
      </main>
    );
  }

  const pendingRestaurants = restaurants.filter((r) => r.status === 'pending');
  const verifiedRedemptions = redemptions.filter((r) => r.status === 'redeemed').length;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pb-12 space-y-6">
      {/* Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-gray-200">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#5B6168]">Platform Operations</p>
          <h1 className="text-3xl font-bold text-[#111315] tracking-tight">Admin Panel</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadAdminData()}
            className="min-h-[42px] px-3.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-[#111315] flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedDemo()}
            className="min-h-[42px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D645D] text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <Database className="w-4 h-4" />
            {seeding ? 'Seeding...' : 'Seed 8 Nepal Restaurants'}
          </button>
        </div>
      </section>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-xl bg-[#F0FDF9] border border-[#0F766E]/25 text-sm text-[#0F766E] flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-1">
          <div className="text-xs font-medium text-[#5B6168]">Pending Approvals</div>
          <div className="text-3xl font-bold text-amber-700 tabular-nums">
            {pendingRestaurants.length}
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-1">
          <div className="text-xs font-medium text-[#5B6168]">Total Restaurants</div>
          <div className="text-3xl font-bold text-[#111315] tabular-nums">{restaurants.length}</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-1">
          <div className="text-xs font-medium text-[#5B6168]">Registered Users</div>
          <div className="text-3xl font-bold text-[#111315] tabular-nums">{users.length}</div>
        </div>
        <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-1">
          <div className="text-xs font-medium text-[#5B6168]">Verified Redemptions</div>
          <div className="text-3xl font-bold text-[#0F766E] tabular-nums">
            {verifiedRedemptions}
          </div>
        </div>
      </section>

      {/* Pending Moderation Queue Highlight */}
      {pendingRestaurants.length > 0 && (
        <section className="bg-amber-50/70 border border-amber-200 rounded-2xl p-5 space-y-3">
          <div className="text-sm font-bold text-amber-950">
            Awaiting Review ({pendingRestaurants.length})
          </div>
          <div className="divide-y divide-amber-200/70">
            {pendingRestaurants.map((rest) => (
              <div
                key={rest.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-display font-bold text-[#111315]">{rest.name}</div>
                  <div className="text-xs text-[#5B6168]">
                    {rest.cuisine} · {rest.neighborhood} · {rest.address}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={moderatingId === rest.id}
                    onClick={() => void handleModerateRestaurant(rest, 'approved')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D645D] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={moderatingId === rest.id}
                    onClick={() => void handleModerateRestaurant(rest, 'rejected')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Admin View Tabs */}
      <div className="inline-flex items-center p-1 bg-gray-100 rounded-xl border border-gray-200/70 overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => setTab('restaurants')}
          className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            tab === 'restaurants'
              ? 'bg-white text-[#111315] shadow-xs'
              : 'text-[#5B6168] hover:text-[#111315]'
          }`}
        >
          <Store className="w-4 h-4" />
          Restaurants ({restaurants.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            tab === 'users'
              ? 'bg-white text-[#111315] shadow-xs'
              : 'text-[#5B6168] hover:text-[#111315]'
          }`}
        >
          <Users className="w-4 h-4" />
          Users ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('logs')}
          className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            tab === 'logs'
              ? 'bg-white text-[#111315] shadow-xs'
              : 'text-[#5B6168] hover:text-[#111315]'
          }`}
        >
          <ScrollText className="w-4 h-4" />
          Redemption Logs ({redemptions.length})
        </button>
      </div>

      {/* Tab Content Tables */}
      <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
        {tab === 'restaurants' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F8F9FA] text-xs text-[#5B6168]">
                  <th className="py-3.5 px-5 font-semibold">Restaurant</th>
                  <th className="py-3.5 px-5 font-semibold">Cuisine &amp; Area</th>
                  <th className="py-3.5 px-5 font-semibold">Coordinates</th>
                  <th className="py-3.5 px-5 font-semibold">Status</th>
                  <th className="py-3.5 px-5 font-semibold text-right">Moderation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {restaurants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#5B6168]">
                      No restaurants yet. Click &ldquo;Seed 8 Nepal Restaurants&rdquo; above to populate sample venues across Kathmandu, Pokhara, and Biratnagar.
                    </td>
                  </tr>
                ) : (
                  restaurants.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50/70">
                      <td className="py-3.5 px-5">
                        <div className="font-semibold text-[#111315]">{r.name}</div>
                        <div className="text-xs text-[#5B6168]">{r.address}</div>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-[#5B6168]">
                        {r.cuisine} · {r.neighborhood}
                      </td>
                      <td className="py-3.5 px-5 text-xs font-mono-code text-[#5B6168]">
                        {r.lat.toFixed(4)}, {r.lng.toFixed(4)}
                      </td>
                      <td className="py-3.5 px-5 text-xs font-semibold">
                        <span
                          className={
                            r.status === 'approved'
                              ? 'text-[#0F766E]'
                              : r.status === 'pending'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }
                        >
                          {r.status === 'approved'
                            ? 'Approved'
                            : r.status === 'pending'
                              ? 'Pending'
                              : 'Rejected'}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap space-x-2">
                        {r.status !== 'approved' && (
                          <button
                            type="button"
                            disabled={moderatingId === r.id}
                            onClick={() => void handleModerateRestaurant(r, 'approved')}
                            className="px-3 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D645D] cursor-pointer disabled:opacity-50"
                          >
                            Approve
                          </button>
                        )}
                        {r.status !== 'rejected' && (
                          <button
                            type="button"
                            disabled={moderatingId === r.id}
                            onClick={() => void handleModerateRestaurant(r, 'rejected')}
                            className="px-3 py-1.5 rounded-lg border border-gray-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                          >
                            Reject
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'users' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F8F9FA] text-xs text-[#5B6168]">
                  <th className="py-3.5 px-5 font-semibold">Name</th>
                  <th className="py-3.5 px-5 font-semibold">Email</th>
                  <th className="py-3.5 px-5 font-semibold">Role</th>
                  <th className="py-3.5 px-5 font-semibold">Subscription</th>
                  <th className="py-3.5 px-5 font-semibold">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#5B6168]">
                      No registered users found yet.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-gray-50/70">
                      <td className="py-3.5 px-5 font-semibold text-[#111315]">{u.displayName}</td>
                      <td className="py-3.5 px-5 text-xs text-[#5B6168]">{u.email}</td>
                      <td className="py-3.5 px-5 text-xs text-[#111315] capitalize">{u.role}</td>
                      <td className="py-3.5 px-5 text-xs font-semibold">
                        <span
                          className={
                            u.subscriptionStatus === 'active' || u.subscriptionStatus === 'trialing'
                              ? 'text-[#0F766E]'
                              : u.subscriptionStatus === 'past_due'
                                ? 'text-amber-700'
                                : 'text-[#5B6168]'
                          }
                        >
                          {u.subscriptionStatus.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-[#5B6168] tabular-nums">
                        {formatDateTime(u.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'logs' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F8F9FA] text-xs text-[#5B6168]">
                  <th className="py-3.5 px-5 font-semibold">Code</th>
                  <th className="py-3.5 px-5 font-semibold">Diner</th>
                  <th className="py-3.5 px-5 font-semibold">Restaurant &amp; Deal</th>
                  <th className="py-3.5 px-5 font-semibold">Status</th>
                  <th className="py-3.5 px-5 font-semibold">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {redemptions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#5B6168]">
                      No redemption logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  redemptions.map((r) => {
                    const expDate = toDateSafe(r.expiresAt);
                    const expired =
                      r.status === 'expired' ||
                      (r.status === 'pending' && expDate !== null && expDate.getTime() <= Date.now());
                    return (
                      <tr key={r.id} className="hover:bg-gray-50/70">
                        <td className="py-3.5 px-5 font-mono-code font-bold text-[#111315]">
                          {r.code}
                        </td>
                        <td className="py-3.5 px-5 text-xs font-medium text-[#111315]">
                          {r.userDisplayName}
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="font-semibold text-[#111315]">{r.restaurantName}</div>
                          <div className="text-xs text-[#5B6168]">{r.dealTitle}</div>
                        </td>
                        <td className="py-3.5 px-5 text-xs font-semibold">
                          <span
                            className={
                              r.status === 'redeemed'
                                ? 'text-[#0F766E]'
                                : expired
                                  ? 'text-[#5B6168]'
                                  : 'text-amber-700'
                            }
                          >
                            {r.status === 'redeemed'
                              ? 'Verified & Redeemed'
                              : expired
                                ? 'Expired'
                                : 'Pending Pass'}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-xs text-[#5B6168] tabular-nums">
                          {formatDateTime(r.redeemedAt || r.createdAt)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
