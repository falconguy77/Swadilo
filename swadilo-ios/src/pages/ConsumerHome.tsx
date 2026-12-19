import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Map as MapIcon,
  List as ListIcon,
  Clock,
  CheckCircle2,
  XCircle,
  Database,
  Search,
  MapPin,
  ArrowRight,
  SlidersHorizontal,
  CreditCard,
  AlertCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDaysSummary, isWithinSchedule } from '../lib/timeUtils';
import { RestaurantArtwork } from '../components/RestaurantArtwork';
import { NeighborhoodMap, type MapVenueItem } from '../components/NeighborhoodMap';
import {
  CUISINES,
  NEPAL_CITIES,
  extractNepalCity,
  type CuisineType,
  type Deal,
  type Restaurant,
} from '../types';

export function ConsumerHome() {
  const {
    user,
    profile,
    isAdmin,
    billingConfig,
    openAuthModal,
    startCheckout,
    openBillingPortal,
  } = useAuth();

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [seedFeedback, setSeedFeedback] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const [billingBusy, setBillingBusy] = useState<'monthly' | 'annual' | 'portal' | null>(null);
  const [billingError, setBillingError] = useState('');

  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [selectedCity, setSelectedCity] = useState<string>('All');
  const [selectedCuisine, setSelectedCuisine] = useState<'All' | CuisineType>('All');
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);

  const fetchCatalog = async () => {
    setLoading(true);
    setCatalogError('');
    try {
      const [restRes, dealRes] = await Promise.all([api.getRestaurants(), api.getDeals()]);
      setRestaurants(restRes.restaurants);
      setDeals(dealRes.deals);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to load restaurants.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchCatalog();
  }, []);

  const handleSeedDemo = async () => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!isAdmin) {
      setSeedFeedback('Sign in with the admin account to seed approved neighborhood restaurants.');
      return;
    }
    setSeeding(true);
    setSeedFeedback('');
    try {
      const result = await api.seedNepalDemo();
      setSeedFeedback(
        `Seeded ${result.restaurantsCreated} Nepal restaurants across Kathmandu, Pokhara & Biratnagar (7 live + 1 pending review) and ${result.dealsCreated} deals.`
      );
      await fetchCatalog();
    } catch (err) {
      setSeedFeedback(err instanceof Error ? err.message : 'Unable to seed demo data.');
    } finally {
      setSeeding(false);
    }
  };

  const handleSubscribe = async (plan: 'monthly' | 'annual') => {
    setBillingError('');
    setBillingBusy(plan);
    try {
      await startCheckout(plan);
    } catch (err) {
      setBillingError(err instanceof Error ? err.message : 'Unable to start Stripe checkout.');
    } finally {
      setBillingBusy(null);
    }
  };

  const handleManageBilling = async () => {
    setBillingError('');
    setBillingBusy('portal');
    try {
      await openBillingPortal();
    } catch (err) {
      setBillingError(err instanceof Error ? err.message : 'Unable to open Stripe Customer Portal.');
    } finally {
      setBillingBusy(null);
    }
  };

  // Pair approved restaurants with their active deals
  const venueItems = useMemo<MapVenueItem[]>(() => {
    const restById = new Map(restaurants.map((r) => [r.id, r]));
    const paired: MapVenueItem[] = [];

    deals.forEach((deal) => {
      const rest = restById.get(deal.restaurantId);
      if (rest) {
        paired.push({ restaurant: rest, deal });
      }
    });

    return paired.sort((a, b) => a.restaurant.name.localeCompare(b.restaurant.name));
  }, [restaurants, deals]);

  const availableCities = useMemo(() => {
    const present = new Set(
      venueItems.map((v) => extractNepalCity(v.restaurant.neighborhood, v.restaurant.address))
    );
    const ordered: string[] = NEPAL_CITIES.filter((c) => present.has(c));
    if (present.has('Other')) ordered.push('Other');
    return ordered;
  }, [venueItems]);

  const availableCuisines = useMemo(() => {
    const scoped =
      selectedCity === 'All'
        ? venueItems
        : venueItems.filter(
            (v) => extractNepalCity(v.restaurant.neighborhood, v.restaurant.address) === selectedCity
          );
    const present = new Set(scoped.map((v) => v.restaurant.cuisine));
    return CUISINES.filter((c) => present.has(c));
  }, [venueItems, selectedCity]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return venueItems.filter(({ restaurant, deal }) => {
      if (selectedCity !== 'All') {
        const city = extractNepalCity(restaurant.neighborhood, restaurant.address);
        if (city !== selectedCity) return false;
      }
      if (selectedCuisine !== 'All' && restaurant.cuisine !== selectedCuisine) {
        return false;
      }
      if (openNowOnly && !isWithinSchedule(restaurant.openDays, restaurant.openTime, restaurant.closeTime)) {
        return false;
      }
      if (q) {
        const match =
          restaurant.name.toLowerCase().includes(q) ||
          restaurant.cuisine.toLowerCase().includes(q) ||
          restaurant.neighborhood.toLowerCase().includes(q) ||
          restaurant.address.toLowerCase().includes(q) ||
          deal.title.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [venueItems, selectedCity, selectedCuisine, openNowOnly, searchTerm]);

  const selectedMapItem = useMemo(() => {
    if (!selectedRestaurantId) return filteredItems[0] || null;
    return filteredItems.find((i) => i.restaurant.id === selectedRestaurantId) || filteredItems[0] || null;
  }, [filteredItems, selectedRestaurantId]);

  const statusText = (status: string) => {
    switch (status) {
      case 'active':
        return 'Active Pass';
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

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pb-12 space-y-6">
      {/* Editorial Neighborhood Header + Stripe Membership Strip */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-gray-200">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-[#5B6168]">
            Kathmandu · Pokhara · Biratnagar · Nepal Dining Club
          </p>
          <h1
            className="text-3xl sm:text-4xl font-bold tracking-tight text-[#111315] leading-[1.12]"
            style={{ textWrap: 'balance' }}
          >
            Curated dining deals across Nepal&apos;s favorite food cities.
          </h1>
        </div>

        {/* Real Stripe Membership Card */}
        <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 shrink-0 lg:min-w-[340px]">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[#111315]">TablePass Membership</div>
              {user && profile ? (
                <div className="text-xs text-[#5B6168] flex items-center gap-1.5">
                  {profile.membershipActive ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                      <span className="text-[#0F766E] font-semibold">
                        {statusText(profile.subscriptionStatus)}
                      </span>
                      <span>· Ready to redeem</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5 text-[#5B6168] shrink-0" />
                      <span className="font-medium text-[#111315]">
                        {statusText(profile.subscriptionStatus)}
                      </span>
                      <span>· Subscribe via Stripe</span>
                    </>
                  )}
                </div>
              ) : (
                <div className="text-xs text-[#5B6168]">
                  Sign in to subscribe and unlock 2-for-1 vouchers
                </div>
              )}
            </div>

            {!user && (
              <button
                type="button"
                onClick={openAuthModal}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D645D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>

          {user && profile && (
            <div className="flex flex-wrap items-center gap-2">
              {profile.membershipActive ? (
                <button
                  type="button"
                  disabled={billingBusy !== null}
                  onClick={() => void handleManageBilling()}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-gray-100 text-[#111315] hover:bg-gray-200 text-xs font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  {billingBusy === 'portal' ? 'Opening...' : 'Manage Billing'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={billingBusy !== null}
                    onClick={() => void handleSubscribe('monthly')}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#0F766E] text-white hover:bg-[#0D645D] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {billingBusy === 'monthly' ? 'Redirecting...' : 'Monthly Plan'}
                  </button>
                  <button
                    type="button"
                    disabled={billingBusy !== null}
                    onClick={() => void handleSubscribe('annual')}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl border border-[#0F766E] text-[#0F766E] hover:bg-[#F0FDF9] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {billingBusy === 'annual' ? 'Redirecting...' : 'Annual Plan'}
                  </button>
                  {profile.hasStripeCustomer && (
                    <button
                      type="button"
                      disabled={billingBusy !== null}
                      onClick={() => void handleManageBilling()}
                      className="min-h-[38px] px-3 py-2 rounded-xl border border-gray-200 text-[#111315] hover:bg-gray-50 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      Manage
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {user && profile && !profile.membershipActive && !billingConfig.configured && (
            <p className="text-[11px] text-[#5B6168]">
              Stripe keys can be configured in <code className="font-mono-code">.env</code> to enable live Checkout.
            </p>
          )}

          {billingError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
              <span>{billingError}</span>
            </div>
          )}
        </div>
      </section>

      {/* Error or Seed Demo Feedback Notice */}
      {catalogError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{catalogError}</span>
        </div>
      )}

      {seedFeedback && (
        <div className="p-3.5 rounded-xl bg-[#F0FDF9] border border-[#0F766E]/25 text-sm text-[#0F766E] flex items-center justify-between gap-3">
          <span>{seedFeedback}</span>
          <button
            type="button"
            onClick={() => setSeedFeedback('')}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter & View Toggle Toolbar */}
      <section className="space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#5B6168] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search restaurants, dishes, or deals..."
              aria-label="Search restaurants and deals"
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white border border-gray-200 text-sm text-[#111315] placeholder:text-[#8A9199] focus:outline-none focus:ring-2 focus:ring-[#0F766E] focus:border-transparent"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Open Now Filter Toggle */}
            <button
              type="button"
              onClick={() => setOpenNowOnly((prev) => !prev)}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                openNowOnly
                  ? 'bg-[#F0FDF9] border-[#0F766E] text-[#0F766E]'
                  : 'bg-white border-gray-200 text-[#111315] hover:bg-gray-50'
              }`}
            >
              <Clock className="w-4 h-4" />
              Open Now
            </button>

            {/* List / Map Segmented Toggle */}
            <div
              role="group"
              aria-label="Display mode"
              className="inline-flex items-center p-1 bg-gray-100 rounded-xl border border-gray-200/70"
            >
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white text-[#111315] shadow-xs'
                    : 'text-[#5B6168] hover:text-[#111315]'
                }`}
              >
                <ListIcon className="w-3.5 h-3.5" />
                List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'map'
                    ? 'bg-white text-[#111315] shadow-xs'
                    : 'text-[#5B6168] hover:text-[#111315]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                Map
              </button>
            </div>

            {/* Quick Seed Button for Admins or when Empty */}
            {(isAdmin || (!loading && venueItems.length === 0)) && (
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedDemo()}
                className="min-h-[44px] px-3.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-[#111315] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <Database className="w-4 h-4 text-[#0F766E]" />
                {seeding ? 'Seeding...' : 'Seed 8 Nepal Venues'}
              </button>
            )}
          </div>
        </div>

        {/* Major Nepal City Selector */}
        {availableCities.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            <MapPin className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mr-1" />
            <button
              type="button"
              onClick={() => {
                setSelectedCity('All');
                setSelectedRestaurantId(null);
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCity === 'All'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-white border border-gray-200 text-[#111315] hover:bg-gray-50'
              }`}
            >
              All Cities
            </button>
            {availableCities.map((city) => (
              <button
                key={city}
                type="button"
                onClick={() => {
                  setSelectedCity(city);
                  setSelectedCuisine('All');
                  setSelectedRestaurantId(null);
                }}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCity === city
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-white border border-gray-200 text-[#111315] hover:bg-gray-50'
                }`}
              >
                {city}
              </button>
            ))}
          </div>
        )}

        {/* Interactive Cuisine Filter Tabs */}
        {availableCuisines.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#5B6168] shrink-0 mr-1" />
            <button
              type="button"
              onClick={() => setSelectedCuisine('All')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCuisine === 'All'
                  ? 'bg-[#111315] text-white'
                  : 'bg-white border border-gray-200 text-[#5B6168] hover:text-[#111315]'
              }`}
            >
              All Cuisines
            </button>
            {availableCuisines.map((cuisine) => (
              <button
                key={cuisine}
                type="button"
                onClick={() => setSelectedCuisine(cuisine)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCuisine === cuisine
                    ? 'bg-[#111315] text-white'
                    : 'bg-white border border-gray-200 text-[#5B6168] hover:text-[#111315]'
                }`}
              >
                {cuisine}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Main Content Area: Loading / Empty / List / Map */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="bg-white border border-gray-200 rounded-2xl overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-gray-200" />
              <div className="p-5 space-y-3">
                <div className="h-3 w-32 bg-gray-200 rounded" />
                <div className="h-5 w-48 bg-gray-200 rounded" />
                <div className="h-4 w-56 bg-gray-100 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : venueItems.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-8 sm:p-12 text-center max-w-xl mx-auto space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F0FDF9] text-[#0F766E] mx-auto flex items-center justify-center">
            <Database className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-[#111315]">No Nepal dining deals live yet</h2>
            <p className="text-sm text-[#5B6168] leading-relaxed">
              Populate 8 realistic restaurants across Kathmandu, Pokhara, and Biratnagar with real map coordinates, opening hours, and 2-for-1 Nepali dining deals.
            </p>
          </div>
          {!user ? (
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer"
            >
              Sign In to Seed Demo Data
            </button>
          ) : isAdmin ? (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedDemo()}
              className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D645D] transition-colors cursor-pointer disabled:opacity-60"
            >
              {seeding ? 'Populating Nepal Venues...' : 'Seed 8 Nepal Restaurants & Deals'}
            </button>
          ) : (
            <p className="text-xs text-[#5B6168]">
              Sign in with the admin account to seed demo listings, or submit a restaurant in the Partner Portal.
            </p>
          )}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-10 text-center space-y-3">
          <h2 className="text-lg font-bold text-[#111315]">No matching restaurants right now</h2>
          <p className="text-sm text-[#5B6168]">
            Try choosing another city, clearing &ldquo;Open Now&rdquo;, or selecting another cuisine.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedCity('All');
              setSelectedCuisine('All');
              setOpenNowOnly(false);
              setSearchTerm('');
            }}
            className="min-h-[42px] px-5 rounded-xl bg-[#111315] text-white text-xs font-semibold hover:bg-[#24282C] transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : viewMode === 'list' ? (
        <section className="space-y-4">
          <div className="text-xs text-[#5B6168] font-medium">
            Showing <span className="tabular-nums font-semibold text-[#111315]">{filteredItems.length}</span>{' '}
            {filteredItems.length === 1 ? 'active offer' : 'active offers'}{' '}
            {selectedCity === 'All' ? 'across Nepal' : `in ${selectedCity}`}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredItems.map(({ restaurant, deal }) => {
              const openNow = isWithinSchedule(
                restaurant.openDays,
                restaurant.openTime,
                restaurant.closeTime
              );

              return (
                <Link
                  key={deal.id}
                  to={`/deal/${deal.id}`}
                  className="group bg-white border border-gray-200 rounded-2xl overflow-hidden flex flex-col hover:border-gray-300 transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-gray-100">
                    <RestaurantArtwork
                      imageUrl={restaurant.imageUrl}
                      name={restaurant.name}
                      cuisine={restaurant.cuisine}
                      neighborhood={restaurant.neighborhood}
                      accentTheme={restaurant.accentTheme}
                      className="group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      {/* Clean Unboxed Metadata */}
                      <div className="flex items-center flex-wrap gap-x-1.5 text-xs text-[#5B6168]">
                        <span>{restaurant.cuisine}</span>
                        <span aria-hidden="true">·</span>
                        <span>{restaurant.neighborhood}</span>
                        <span aria-hidden="true">·</span>
                        <span className={openNow ? 'text-[#0F766E] font-semibold' : 'text-[#5B6168]'}>
                          {openNow ? 'Open now' : `Opens ${restaurant.openTime}`}
                        </span>
                      </div>

                      <h2 className="text-lg font-bold text-[#111315] leading-snug group-hover:text-[#0F766E] transition-colors">
                        {restaurant.name}
                      </h2>

                      <p className="text-sm font-semibold text-[#0F766E] leading-snug">
                        {deal.title}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-2 text-xs text-[#5B6168]">
                      <span className="truncate">
                        {formatDaysSummary(deal.allowedDays)} · {deal.validHoursStart}–{deal.validHoursEnd} · Every{' '}
                        <span className="tabular-nums">{deal.cooldownDays}d</span>
                      </span>
                      <ArrowRight className="w-4 h-4 text-[#111315] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ) : (
        /* Interactive Leaflet Map + Synced Venue List */
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 xl:col-span-8 space-y-3">
            <NeighborhoodMap
              items={filteredItems}
              selectedRestaurantId={selectedMapItem?.restaurant.id ?? null}
              onSelectRestaurant={(id) => setSelectedRestaurantId(id)}
              heightClass="h-[420px] sm:h-[520px] lg:h-[600px]"
            />

            {/* Mobile Focused Venue Preview Bar */}
            {selectedMapItem && (
              <div className="lg:hidden bg-white border border-gray-200 rounded-2xl p-4 flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs text-[#5B6168]">
                    {selectedMapItem.restaurant.cuisine} · {selectedMapItem.restaurant.neighborhood}
                  </div>
                  <div className="font-display font-bold text-[#111315] truncate">
                    {selectedMapItem.restaurant.name}
                  </div>
                  <div className="text-xs font-semibold text-[#0F766E] truncate">
                    {selectedMapItem.deal.title}
                  </div>
                </div>
                <Link
                  to={`/deal/${selectedMapItem.deal.id}`}
                  className="min-h-[42px] px-4 rounded-xl bg-[#0F766E] text-white text-xs font-semibold flex items-center justify-center whitespace-nowrap shrink-0"
                >
                  View Deal
                </Link>
              </div>
            )}
          </div>

          {/* Desktop Synced Scrollable Venue List */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-2.5 lg:max-h-[600px] lg:overflow-y-auto pr-0.5">
            {filteredItems.map(({ restaurant, deal }) => {
              const isSelected = selectedMapItem?.restaurant.id === restaurant.id;
              const openNow = isWithinSchedule(
                restaurant.openDays,
                restaurant.openTime,
                restaurant.closeTime
              );

              return (
                <div
                  key={deal.id}
                  onMouseEnter={() => setSelectedRestaurantId(restaurant.id)}
                  onClick={() => setSelectedRestaurantId(restaurant.id)}
                  className={`bg-white rounded-2xl p-4 border transition-colors cursor-pointer space-y-2 ${
                    isSelected ? 'border-[#0F766E] bg-[#F0FDF9]/40' : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs text-[#5B6168]">
                        {restaurant.cuisine} ·{' '}
                        <span className={openNow ? 'text-[#0F766E] font-medium' : ''}>
                          {openNow ? 'Open now' : 'Closed'}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[#111315] truncate">
                        {restaurant.name}
                      </h3>
                      <p className="text-xs font-semibold text-[#0F766E]">{deal.title}</p>
                    </div>
                    <Link
                      to={`/deal/${deal.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="min-h-[38px] px-3 rounded-lg bg-[#111315] text-white text-xs font-semibold flex items-center whitespace-nowrap shrink-0 hover:bg-[#24282C] transition-colors"
                    >
                      Open
                    </Link>
                  </div>
                  <div className="text-xs text-[#5B6168] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{restaurant.address}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
