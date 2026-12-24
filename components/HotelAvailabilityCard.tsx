import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Hotel,
  Star,
  MapPin,
  Loader2,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ShieldCheck,
  Search,
  Bed,
  Users,
  Calendar,
  Sparkles,
} from 'lucide-react';
import {
  DailyItinerary,
  DestinationContext,
  HotelAvailabilityResult,
  HotelCheckRateResponse,
  HotelRateOption,
  HotelRoomOption,
  UserPreferences,
} from '../types';
import {
  formatCancellationDate,
  resolveHotelbedsDestinationCode,
  searchHotelAvailability,
  verifyHotelRate,
} from '../services/hotelAvailabilityService';
import { triggerDestinationSync } from '../services/hotelDestinationService';
import {
  ExchangeRateTable,
  convertProviderAmount,
  formatExactCurrency,
  getExchangeRates,
} from '../services/currencyService';
import { LearnedPreferenceProfile } from '../services/preferenceLearningService';
import {
  RankedHotelRecommendation,
  SelectedHotelState,
  buildSelectedHotelState,
  recommendHotels,
} from '../services/hotelRecommendationService';
import { buildHotelRecommendationExplanation } from '../services/explanationService';
import { getSuggestedCitiesForCountry } from '../services/airportResolutionService';
import { ExplanationModal } from './ExplanationModal';

interface HotelAvailabilityCardProps {
  departureCity?: string;
  destinationName: string;
  destinationContext?: DestinationContext | null;
  checkInDate: string;
  checkOutDate: string;
  travelers: number;
  /** Target display currency from the authenticated user's profile */
  targetCurrency: string;
  /** Optional inputs for personalized AI hotel recommendation & auto-selection */
  userPreferences?: UserPreferences | null;
  learnedPreferences?: LearnedPreferenceProfile | null;
  tripTheme?: string;
  plannedBudget?: number;
  selectedFlightCostInTargetCurrency?: number | null;
  itinerary?: DailyItinerary[];
  selectedHotel?: SelectedHotelState | null;
  onSelectHotel?: (selection: SelectedHotelState | null) => void;
}

export const HotelAvailabilityCard: React.FC<HotelAvailabilityCardProps> = ({
  departureCity,
  destinationName,
  destinationContext,
  checkInDate,
  checkOutDate,
  travelers,
  targetCurrency,
  userPreferences,
  learnedPreferences,
  tripTheme,
  plannedBudget,
  selectedFlightCostInTargetCurrency,
  itinerary,
  selectedHotel,
  onSelectHotel,
}) => {
  const effectiveDestName = destinationContext?.displayName || destinationName || '';
  const isCountryOnlyDest = Boolean(destinationContext?.isCountryOnly);
  const [destCode, setDestCode] = useState<string>('');
  const [resolvedLabel, setResolvedLabel] = useState<string>('');
  const [checkIn, setCheckIn] = useState<string>(checkInDate || '');
  const [checkOut, setCheckOut] = useState<string>(checkOutDate || '');
  const [rooms, setRooms] = useState<number>(1);
  const [adults, setAdults] = useState<number>(Math.max(1, Number(travelers) || 1));
  const [children, setChildren] = useState<number>(0);
  const [childrenAgesText, setChildrenAgesText] = useState<string>('');

  const [hotels, setHotels] = useState<HotelAvailabilityResult[]>([]);
  const [totalReported, setTotalReported] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const [expandedHotelCode, setExpandedHotelCode] = useState<number | null>(null);

  // CheckRate verification state keyed by original rateKey
  const [verifyingRateKey, setVerifyingRateKey] = useState<string | null>(null);
  const [verifiedRates, setVerifiedRates] = useState<Record<string, HotelCheckRateResponse>>({});
  const [verifyErrors, setVerifyErrors] = useState<Record<string, string>>({});
  const [excludedRateKeys, setExcludedRateKeys] = useState<Set<string>>(() => new Set());
  const autoVerifyAttemptedRef = useRef<Set<string>>(new Set());

  // Personalized AI recommendation & auto-selection state
  const [autoSelectEnabled, setAutoSelectEnabled] = useState<boolean>(true);
  const [manualOverrideActive, setManualOverrideActive] = useState<boolean>(false);
  const [localSelectedHotel, setLocalSelectedHotel] = useState<SelectedHotelState | null>(null);
  const [explanationTarget, setExplanationTarget] = useState<RankedHotelRecommendation | null>(null);

  const activeSelectedHotel = selectedHotel !== undefined ? selectedHotel : localSelectedHotel;

  const commitSelectedHotel = useCallback(
    (next: SelectedHotelState | null) => {
      if (selectedHotel === undefined) {
        setLocalSelectedHotel(next);
      }
      if (onSelectHotel) {
        onSelectHotel(next);
      }
    },
    [selectedHotel, onSelectHotel]
  );

  // Live exchange-rate tables keyed by provider source currency (re-converts without re-querying Hotelbeds)
  const [fxTables, setFxTables] = useState<Record<string, ExchangeRateTable | null>>({});

  const activeTargetCurrency = (targetCurrency || 'EUR').trim().toUpperCase();

  // Fetch live exchange rates for any distinct provider currencies present in results or verified rates
  useEffect(() => {
    const sourceCurrencies = new Set<string>();
    for (const h of hotels) {
      if (h.currency) sourceCurrencies.add(h.currency.trim().toUpperCase());
      for (const r of h.rooms) {
        for (const rt of r.rates) {
          if (rt.currency) sourceCurrencies.add(rt.currency.trim().toUpperCase());
        }
      }
    }
    for (const v of Object.values(verifiedRates)) {
      if (v.rate?.currency) sourceCurrencies.add(v.rate.currency.trim().toUpperCase());
    }

    let cancelled = false;
    sourceCurrencies.forEach((src) => {
      if (src === activeTargetCurrency) return;
      if (src in fxTables && fxTables[src] !== undefined) return;
      getExchangeRates(src).then((table) => {
        if (cancelled) return;
        setFxTables((prev) => ({ ...prev, [src]: table }));
      });
    });

    return () => {
      cancelled = true;
    };
  }, [hotels, verifiedRates, activeTargetCurrency, fxTables]);

  const formatConverted = useCallback(
    (amount: number, sourceCurrency: string) => {
      const src = (sourceCurrency || 'EUR').trim().toUpperCase();
      return convertProviderAmount(amount, src, activeTargetCurrency, fxTables[src] || null);
    },
    [activeTargetCurrency, fxTables]
  );

  const lastAutoSearchKeyRef = useRef<string | null>(null);
  const searchRequestIdRef = useRef<number>(0);
  const syncedCountriesAttemptedRef = useRef<Set<string>>(new Set());
  const [isSyncingCountry, setIsSyncingCountry] = useState<boolean>(false);

  useEffect(() => {
    if (checkInDate) setCheckIn(checkInDate);
    if (checkOutDate) setCheckOut(checkOutDate);
  }, [checkInDate, checkOutDate]);

  useEffect(() => {
    if (travelers && travelers >= 1) {
      setAdults(travelers);
    }
  }, [travelers]);

  // Resolve official Hotelbeds destination code from authoritative DestinationContext
  // Preserves rooms, adults, children, childrenAgesText, checkIn, and checkOut untouched.
  // Never uses departureCity as the hotel destination; never guesses a city for country-only destinations.
  useEffect(() => {
    let cancelled = false;
    searchRequestIdRef.current += 1; // Invalidate any in-flight hotel availability request
    setDestCode('');
    setResolvedLabel('');
    setHotels([]);
    setTotalReported(0);
    setHasSearched(false);
    setError(null);
    setVerifiedRates({});
    setVerifyErrors({});
    setExcludedRateKeys(new Set());
    autoVerifyAttemptedRef.current.clear();
    setManualOverrideActive(false);
    commitSelectedHotel(null);
    lastAutoSearchKeyRef.current = null;

    if (!effectiveDestName.trim()) {
      return () => {
        cancelled = true;
      };
    }

    if (isCountryOnlyDest) {
      setShowFilters(true);
      return () => {
        cancelled = true;
      };
    }

    if (destinationContext?.hotelDestinationCode) {
      setDestCode(destinationContext.hotelDestinationCode);
      setResolvedLabel(
        `${destinationContext.cityName || effectiveDestName}${destinationContext.countryCode ? `, ${destinationContext.countryCode}` : ''}`
      );
      return () => {
        cancelled = true;
      };
    }

    const lookupQuery =
      destinationContext?.cityName && destinationContext?.countryCode
        ? `${destinationContext.cityName}, ${destinationContext.countryCode}`
        : effectiveDestName;

    (async () => {
      let resolved = await resolveHotelbedsDestinationCode(lookupQuery);
      if (cancelled) return;

      // One-shot on-demand country sync when destination isn't in local DB yet
      const isoCountry = destinationContext?.countryCode?.trim().toUpperCase();
      if (
        !resolved &&
        isoCountry &&
        /^[A-Z]{2}$/.test(isoCountry) &&
        !syncedCountriesAttemptedRef.current.has(isoCountry)
      ) {
        syncedCountriesAttemptedRef.current.add(isoCountry);
        setIsSyncingCountry(true);
        try {
          await triggerDestinationSync({ countryCode: isoCountry });
          if (cancelled) return;
          resolved = await resolveHotelbedsDestinationCode(lookupQuery);
        } catch {
          // Graceful fallback: leave resolved null and show user-friendly message
        } finally {
          if (!cancelled) setIsSyncingCountry(false);
        }
      }

      if (cancelled) return;
      if (resolved) {
        setDestCode(resolved.code);
        setResolvedLabel(`${resolved.name}, ${resolved.countryCode}`);
      } else {
        setDestCode('');
        setResolvedLabel('');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [effectiveDestName, isCountryOnlyDest, destinationContext?.cityName, destinationContext?.countryCode, destinationContext?.hotelDestinationCode]);

  const executeSearch = useCallback(async (params: {
    code: string;
    name: string;
    inDate: string;
    outDate: string;
    roomCount: number;
    adultCount: number;
    childCount: number;
    childAgesStr: string;
  }) => {
    const cleanCode = params.code.trim().toUpperCase();
    if (!cleanCode && !params.name.trim()) {
      setError('Destination is required to search hotels.');
      setShowFilters(true);
      return;
    }
    if (!params.inDate || !params.outDate) {
      setError('Check-in and check-out dates are required to search hotels.');
      setShowFilters(true);
      return;
    }
    if (params.outDate <= params.inDate) {
      setError('Check-out date must be after the check-in date.');
      setShowFilters(true);
      return;
    }

    let parsedAges: number[] | undefined;
    if (params.childCount > 0) {
      parsedAges = params.childAgesStr
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 17);
      if (parsedAges.length !== params.childCount) {
        setError(`Enter ${params.childCount} child age(s) separated by commas (0–17).`);
        setShowFilters(true);
        return;
      }
    }

    setLoading(true);
    setError(null);
    setHasSearched(true);
    const requestId = ++searchRequestIdRef.current;

    try {
      const res = await searchHotelAvailability({
        destinationCode: cleanCode || undefined,
        destinationName: !cleanCode ? params.name : undefined,
        checkIn: params.inDate,
        checkOut: params.outDate,
        rooms: params.roomCount,
        adults: params.adultCount,
        children: params.childCount,
        ...(parsedAges ? { childrenAges: parsedAges } : {}),
      });
      // Ignore stale response if destination or search changed while request was in flight
      if (requestId !== searchRequestIdRef.current) return;
      setHotels(res.hotels);
      setTotalReported(res.total);
      setVerifiedRates({});
      setVerifyErrors({});
      setExcludedRateKeys(new Set());
      autoVerifyAttemptedRef.current.clear();
      setManualOverrideActive(false);
      commitSelectedHotel(null);
      if (res.destinationCode && !cleanCode) {
        setDestCode(res.destinationCode);
      }
    } catch (err: any) {
      if (requestId !== searchRequestIdRef.current) return;
      setHotels([]);
      setTotalReported(0);
      setError(err?.message || 'Unable to load hotel availability from Hotelbeds.');
    } finally {
      if (requestId === searchRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Automatically trigger search once destination code + valid dates are ready
  useEffect(() => {
    if (!destCode || !checkIn || !checkOut || checkOut <= checkIn) return;
    const key = `${destCode}|${checkIn}|${checkOut}|${rooms}|${adults}|${children}`;
    if (lastAutoSearchKeyRef.current === key) return;
    lastAutoSearchKeyRef.current = key;

    executeSearch({
      code: destCode,
      name: destinationName,
      inDate: checkIn,
      outDate: checkOut,
      roomCount: rooms,
      adultCount: adults,
      childCount: children,
      childAgesStr: childrenAgesText,
    });
  }, [destCode, checkIn, checkOut, rooms, adults, children, destinationName, childrenAgesText, executeSearch]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch({
      code: destCode,
      name: destinationName,
      inDate: checkIn,
      outDate: checkOut,
      roomCount: rooms,
      adultCount: adults,
      childCount: children,
      childAgesStr: childrenAgesText,
    });
  };

  const handleVerifyRate = async (rate: HotelRateOption) => {
    if (verifyingRateKey) return;
    setVerifyingRateKey(rate.rateKey);
    setVerifyErrors((prev) => {
      const next = { ...prev };
      delete next[rate.rateKey];
      return next;
    });

    try {
      const res = await verifyHotelRate(rate.rateKey);
      setVerifiedRates((prev) => ({
        ...prev,
        [rate.rateKey]: res,
      }));
      if (activeSelectedHotel && activeSelectedHotel.rateKey === rate.rateKey) {
        commitSelectedHotel({
          ...activeSelectedHotel,
          rate: res.rate,
          originalAmount: res.rate.sellingRate ?? res.rate.net,
          originalCurrency: (res.rate.currency || activeSelectedHotel.originalCurrency).toUpperCase(),
          isVerified: true,
        });
      }
    } catch (err: any) {
      setVerifyErrors((prev) => ({
        ...prev,
        [rate.rateKey]: err?.message || 'Rate verification failed.',
      }));
    } finally {
      setVerifyingRateKey(null);
    }
  };

  // Compute deterministic personalized hotel ranking
  const tripDays = useMemo(() => {
    if (!checkIn || !checkOut) return 1;
    const diff = Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (24 * 60 * 60 * 1000));
    return Math.max(1, Number.isFinite(diff) ? diff : 1);
  }, [checkIn, checkOut]);

  const verifiedRatesByKey = useMemo(() => {
    const map: Record<string, HotelRateOption> = {};
    for (const [k, v] of Object.entries(verifiedRates)) {
      if (v?.rate) map[k] = v.rate;
    }
    return map;
  }, [verifiedRates]);

  const verifiedRateKeys = useMemo(
    () => new Set(Object.keys(verifiedRates)),
    [verifiedRates]
  );

  const recommendation = useMemo(
    () =>
      recommendHotels({
        hotels,
        userPreferences,
        learnedPreferences,
        destinationName: effectiveDestName,
        tripTheme,
        requestedRooms: rooms,
        requestedAdults: adults,
        requestedChildren: children,
        tripDays,
        plannedBudget,
        selectedFlightCostInTargetCurrency,
        targetCurrency: activeTargetCurrency,
        fxTables,
        itinerary,
        excludedRateKeys,
        verifiedRateKeys,
        verifiedRatesByKey,
      }),
    [
      hotels,
      userPreferences,
      learnedPreferences,
      effectiveDestName,
      tripTheme,
      rooms,
      adults,
      children,
      tripDays,
      plannedBudget,
      selectedFlightCostInTargetCurrency,
      activeTargetCurrency,
      fxTables,
      itinerary,
      excludedRateKeys,
      verifiedRateKeys,
      verifiedRatesByKey,
    ]
  );

  // Automatic selection of best eligible hotel when enabled & no manual override is active
  useEffect(() => {
    if (!autoSelectEnabled || manualOverrideActive || loading) return;
    const best = recommendation.recommendedHotel;
    if (!best) return;

    if (
      activeSelectedHotel &&
      activeSelectedHotel.selectionSource === 'ai_recommended' &&
      activeSelectedHotel.rateKey === best.bestRate.rateKey &&
      activeSelectedHotel.isVerified === best.isVerified
    ) {
      return;
    }

    commitSelectedHotel(
      buildSelectedHotelState(best, 'ai_recommended', best.bestRoom, best.bestRate, best.isVerified)
    );
  }, [autoSelectEnabled, manualOverrideActive, loading, recommendation.recommendedHotel, activeSelectedHotel, commitSelectedHotel]);

  // Automatic CheckRate verification on the AI-recommended rate (once per rateKey, zero infinite retries)
  useEffect(() => {
    if (!autoSelectEnabled || manualOverrideActive || loading) return;
    const best = recommendation.recommendedHotel;
    if (!best) return;
    const rk = best.bestRate.rateKey;
    if (verifiedRateKeys.has(rk) || autoVerifyAttemptedRef.current.has(rk) || verifyingRateKey) return;

    autoVerifyAttemptedRef.current.add(rk);
    let cancelled = false;

    (async () => {
      try {
        const res = await verifyHotelRate(rk);
        if (cancelled) return;
        setVerifiedRates((prev) => ({ ...prev, [rk]: res }));
      } catch (err: any) {
        if (cancelled) return;
        const msg = String(err?.message || '').toLowerCase();
        // If rate is explicitly unavailable/invalid, exclude it so recommendation falls back to next eligible option
        if (msg.includes('unavailable') || msg.includes('not available') || msg.includes('expired') || msg.includes('invalid rate')) {
          setExcludedRateKeys((prev) => {
            const next = new Set(prev);
            next.add(rk);
            return next;
          });
        } else {
          setVerifyErrors((prev) => ({
            ...prev,
            [rk]: err?.message || 'Automatic CheckRate verification unavailable; you can retry manually.',
          }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [autoSelectEnabled, manualOverrideActive, loading, recommendation.recommendedHotel, verifiedRateKeys, verifyingRateKey]);

  const handleManualSelect = (
    ranked: RankedHotelRecommendation,
    room?: HotelRoomOption,
    rate?: HotelRateOption
  ) => {
    const chosenRoom = room || ranked.bestRoom;
    const chosenRate = rate || ranked.bestRate;
    const isVerified = verifiedRateKeys.has(chosenRate.rateKey);
    setManualOverrideActive(true);
    commitSelectedHotel(
      buildSelectedHotelState(ranked, 'manual', chosenRoom, chosenRate, isVerified)
    );
  };

  const handleRerunRecommendation = () => {
    setManualOverrideActive(false);
    setAutoSelectEnabled(true);
    const best = recommendation.recommendedHotel;
    if (best) {
      commitSelectedHotel(
        buildSelectedHotelState(best, 'ai_recommended', best.bestRoom, best.bestRate, best.isVerified)
      );
    }
  };

  const orderedRankedHotels = useMemo(() => {
    if (!recommendation.rankedHotels.length) return [];
    return recommendation.rankedHotels;
  }, [recommendation.rankedHotels]);

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-6 pb-24 space-y-4">
      {/* Header bar */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-indigo-50 dark:bg-indigo-900/30 rounded-xl text-indigo-600 dark:text-indigo-400 shrink-0">
              <Hotel size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-slate-900 dark:text-white tracking-tight truncate">
                  Hotels in {resolvedLabel || destinationName || 'Destination'}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-[#EEF2FF] text-[#4F46E5] dark:bg-indigo-900/40 dark:text-indigo-300">
                  Hotelbeds Test API
                </span>
              </div>
              <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                {departureCity ? `Departing from ${departureCity} • ` : ''}
                {isSyncingCountry
                  ? `Preparing hotel destinations for ${effectiveDestName}...`
                  : destCode
                  ? `Searching live hotels in ${resolvedLabel || effectiveDestName}`
                  : `Preparing hotel availability for ${effectiveDestName || 'this destination'}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                executeSearch({
                  code: destCode,
                  name: destinationName,
                  inDate: checkIn,
                  outDate: checkOut,
                  roomCount: rooms,
                  adultCount: adults,
                  childCount: children,
                  childAgesStr: childrenAgesText,
                })
              }
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setShowFilters((p) => !p)}
              className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 rounded-xl text-xs font-bold flex items-center gap-1"
            >
              <span>{showFilters ? 'Hide' : 'Edit Search'}</span>
              {showFilters ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          </div>
        </div>

        {/* Trip dates & occupancy summary */}
        <div className="flex flex-wrap gap-3 text-[11px] font-bold text-slate-600 dark:text-slate-300 pt-1">
          <span className="inline-flex items-center gap-1">
            <Calendar size={13} className="text-indigo-500" />
            {checkIn || 'No check-in'} → {checkOut || 'No check-out'}
          </span>
          <span className="inline-flex items-center gap-1">
            <Bed size={13} className="text-indigo-500" />
            {rooms} room{rooms > 1 ? 's' : ''}
          </span>
          <span className="inline-flex items-center gap-1">
            <Users size={13} className="text-indigo-500" />
            {adults} adult{adults > 1 ? 's' : ''}
            {children > 0 ? `, ${children} child${children > 1 ? 'ren' : ''}` : ''}
          </span>
        </div>

        {/* Friendly city selector for country-only destinations (e.g. Nigeria) */}
        {isCountryOnlyDest && !destCode && (
          <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800 rounded-xl space-y-2">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Select a city in {effectiveDestName} to find available hotels:
            </p>
            <div className="flex flex-wrap gap-2">
              {getSuggestedCitiesForCountry(destinationContext?.countryCode).map((c) => (
                <button
                  key={c.airportCode}
                  type="button"
                  onClick={() => {
                    const code = c.hotelDestinationCode || c.airportCode;
                    setDestCode(code);
                    setResolvedLabel(`${c.city}, ${c.countryCode}`);
                    setError(null);
                  }}
                  className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white hover:bg-[#4F46E5] hover:text-white hover:border-[#4F46E5] transition-colors"
                >
                  {c.city}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Editable search form */}
        {showFilters && (
          <form
            onSubmit={handleManualSubmit}
            className="pt-3 border-t border-slate-100 dark:border-slate-700 space-y-2.5"
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                  Destination
                </label>
                <input
                  type="text"
                  value={resolvedLabel || effectiveDestName || destCode}
                  readOnly
                  placeholder="Auto-resolved from trip"
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-slate-100 dark:bg-slate-900 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-200"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                  Check-in
                </label>
                <input
                  type="date"
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                  Check-out
                </label>
                <input
                  type="date"
                  value={checkOut}
                  min={checkIn}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                  Rooms
                </label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={rooms}
                  onChange={(e) => setRooms(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                  Adults
                </label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={adults}
                  onChange={(e) => setAdults(Math.max(1, Math.min(16, Number(e.target.value) || 1)))}
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                  Children
                </label>
                <input
                  type="number"
                  min={0}
                  max={8}
                  value={children}
                  onChange={(e) => setChildren(Math.max(0, Math.min(8, Number(e.target.value) || 0)))}
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
              {children > 0 && (
                <div>
                  <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                    Child Ages
                  </label>
                  <input
                    type="text"
                    value={childrenAgesText}
                    onChange={(e) => setChildrenAgesText(e.target.value)}
                    placeholder="e.g. 6, 10"
                    className="w-full px-2.5 py-1.5 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="px-3 py-1.5 bg-[#9333EA] hover:bg-purple-700 text-white rounded-lg text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Search size={13} /> Search Hotels
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Loading state */}
      {loading && (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 size={32} className="text-indigo-600 animate-spin" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            Checking live hotel availability via Hotelbeds...
          </p>
          <p className="text-xs text-gray-400">
            {destCode || destinationName} • {checkIn} to {checkOut}
          </p>
        </div>
      )}

      {/* Error state with Retry (never fake hotels) */}
      {!loading && error && (
        <div className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={() =>
              executeSearch({
                code: destCode,
                name: destinationName,
                inDate: checkIn,
                outDate: checkOut,
                roomCount: rooms,
                adultCount: adults,
                childCount: children,
                childAgesStr: childrenAgesText,
              })
            }
            className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-700 rounded-lg text-xs font-black text-red-600 dark:text-red-300 flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      )}

      {/* Missing destination/dates or country-only prompt */}
      {!loading && !error && !hasSearched && (
        <div className="p-6 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 text-center space-y-2.5">
          <Hotel size={28} className="mx-auto text-indigo-400" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            {isSyncingCountry
              ? `Preparing hotel availability for ${effectiveDestName}. Please wait a moment...`
              : isCountryOnlyDest && !destCode
              ? `Which city in ${effectiveDestName} would you like to stay in? Choose one above.`
              : !destCode
              ? `Hotel availability is not currently available for "${effectiveDestName}". Try choosing a major nearby city or retry.`
              : 'Select check-in and check-out dates to check live hotel availability.'}
          </p>
          <button
            type="button"
            onClick={() => setShowFilters(true)}
            className="px-4 py-2 bg-[#9333EA] hover:bg-purple-700 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5"
          >
            <Search size={13} /> Search Hotels
          </button>
        </div>
      )}

      {/* Zero availability state */}
      {!loading && !error && hasSearched && hotels.length === 0 && (
        <div className="p-8 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 text-center space-y-2">
          <Hotel size={28} className="mx-auto text-gray-300 dark:text-slate-600" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            No hotels available for your selected destination and dates.
          </p>
          <p className="text-xs text-gray-400">
            Try changing your check-in/check-out dates or room occupancy.
          </p>
        </div>
      )}

      {/* Real Hotelbeds results — ranked by Personalized AI Hotel Recommendation Engine */}
      {!loading && !error && hotels.length > 0 && (
        <div className="space-y-4">
          {/* AI Selection Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-800 px-4 py-3 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-white">
                <Sparkles size={14} className="text-indigo-600 dark:text-indigo-400" />
                AI Hotel Selection: {autoSelectEnabled ? 'ON' : 'OFF'}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                Showing {orderedRankedHotels.length} eligible of {totalReported} hotel{totalReported === 1 ? '' : 's'}
                {recommendation.ineligibleHotels.length > 0
                  ? ` (${recommendation.ineligibleHotels.length} excluded for occupancy/rate)`
                  : ''}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAutoSelectEnabled((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                  autoSelectEnabled
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-50 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600'
                }`}
              >
                {autoSelectEnabled ? 'Pause Auto-Select' : 'Enable Auto-Select'}
              </button>
              <button
                type="button"
                onClick={handleRerunRecommendation}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700/60 transition-colors"
              >
                Recommend Best
              </button>
            </div>
          </div>

          {orderedRankedHotels.length === 0 && (
            <div className="p-6 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl text-center space-y-1.5">
              <p className="text-sm font-black text-amber-800 dark:text-amber-300">
                No eligible hotels match your party occupancy or verified availability.
              </p>
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Adjust rooms, guests, or dates and search again.
              </p>
            </div>
          )}

          {orderedRankedHotels.map((ranked, index) => {
            const hotel = ranked.hotel;
            const isExpanded = expandedHotelCode === hotel.code;
            const primaryImage = hotel.images[0] || null;
            const isRecommended = index === 0;
            const isSelectedHotel = activeSelectedHotel?.hotelCode === hotel.code;
            const isManualSelection = isSelectedHotel && activeSelectedHotel?.selectionSource === 'manual';

            return (
              <div
                key={hotel.code}
                className={`bg-white dark:bg-slate-800 rounded-3xl border shadow-sm overflow-hidden transition-all hover:shadow-md ${
                  isSelectedHotel
                    ? 'border-[#4F46E5] ring-2 ring-indigo-500/20'
                    : isRecommended
                    ? 'border-indigo-200 dark:border-indigo-800'
                    : 'border-slate-100 dark:border-slate-700'
                }`}
              >
                {/* AI Recommended / Selected Banner */}
                {(isRecommended || isSelectedHotel) && (
                  <div className="px-4 md:px-5 py-2 bg-indigo-50/80 dark:bg-indigo-950/40 border-b border-indigo-100 dark:border-indigo-900/50 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {isRecommended && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#4F46E5] text-white text-[10px] font-black uppercase tracking-wider">
                          <Sparkles size={11} /> AI Recommended for You
                        </span>
                      )}
                      {isSelectedHotel && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-black uppercase tracking-wider">
                          <CheckCircle2 size={11} />
                          {isManualSelection ? 'Selected Manually' : 'Selected for Your Trip'}
                        </span>
                      )}
                      <span className="text-[11px] font-black text-indigo-700 dark:text-indigo-300">
                        Match Score: {ranked.score}/100
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExplanationTarget(ranked)}
                      className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
                    >
                      <Sparkles size={12} /> Why this hotel?
                    </button>
                  </div>
                )}
                <div className="flex flex-col md:flex-row">
                  {/* Hero image if supplied by Hotelbeds Content API (never fake stock images) */}
                  <div className="relative h-48 md:h-auto md:min-h-[190px] md:w-72 lg:w-80 shrink-0 bg-slate-100 dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                    {primaryImage ? (
                      <img
                        src={primaryImage}
                        alt={hotel.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-slate-400">
                        <Hotel size={36} />
                        <span className="text-[11px] font-semibold">Photo not provided</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent md:hidden" />
                    <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between gap-2 text-white md:hidden">
                      <div className="min-w-0">
                        <h3 className="text-xl font-black tracking-tight truncate">{hotel.name}</h3>
                        <div className="flex items-center gap-2 text-xs font-semibold opacity-95 flex-wrap">
                          {hotel.starRating !== null && (
                            <span className="inline-flex items-center gap-1">
                              {hotel.starRating} Stars <Star size={12} className="fill-yellow-400 text-yellow-400" />
                            </span>
                          )}
                          {hotel.zoneName && <span>• {hotel.zoneName}</span>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[10px] font-bold uppercase opacity-80">From</p>
                        {(() => {
                          const conv = formatConverted(hotel.minRate, hotel.currency);
                          return (
                            <>
                              <p className="text-lg font-black leading-none">
                                {formatExactCurrency(conv.displayAmount, conv.displayCurrency)}
                              </p>
                              <p className="text-[9px] font-semibold opacity-85 mt-0.5">
                                {conv.isConverted
                                  ? `Est. • Orig: ${formatExactCurrency(conv.originalAmount, conv.originalCurrency)}`
                                  : 'total stay'}
                              </p>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0 p-4 md:p-5 flex flex-col justify-between gap-3">
                    <div className="space-y-2.5">
                      <div className="hidden md:flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="text-xl font-black tracking-tight text-slate-900 dark:text-white truncate">{hotel.name}</h3>
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 flex-wrap mt-0.5">
                            {hotel.starRating !== null && (
                              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                {hotel.starRating} Stars <Star size={12} className="fill-yellow-400 text-yellow-400" />
                              </span>
                            )}
                            {hotel.zoneName && <span>• {hotel.zoneName}</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[10px] font-bold uppercase text-slate-400">From</p>
                          {(() => {
                            const conv = formatConverted(hotel.minRate, hotel.currency);
                            return (
                              <>
                                <p className="text-2xl font-black leading-none text-indigo-600 dark:text-indigo-400">
                                  {formatExactCurrency(conv.displayAmount, conv.displayCurrency)}
                                </p>
                                <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                  {conv.isConverted
                                    ? `Est. • Orig: ${formatExactCurrency(conv.originalAmount, conv.originalCurrency)}`
                                    : 'total stay'}
                                </p>
                              </>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <MapPin size={14} className="shrink-0 mt-0.5 text-indigo-500" />
                        <span>
                          {hotel.address
                            ? `${hotel.address}${hotel.city ? `, ${hotel.city}` : ''}`
                            : hotel.zoneName
                            ? `${hotel.zoneName}, ${hotel.destinationName}`
                            : `${hotel.destinationName} (address not provided)`}
                        </span>
                      </div>

                      {/* Amenities (only if supplied by Hotelbeds Content API) */}
                      {hotel.amenities.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {hotel.amenities.map((amenity, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-[10px] font-bold"
                            >
                              {amenity}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Grounded Recommendation Reasons */}
                    {ranked.reasons.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ranked.reasons.slice(0, 3).map((r, rIdx) => (
                          <span
                            key={rIdx}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            <CheckCircle2 size={10} className="text-emerald-500 shrink-0" />
                            {r.text}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {!isRecommended && !isSelectedHotel && (
                        <button
                          type="button"
                          onClick={() => setExplanationTarget(ranked)}
                          className="px-3 py-2 rounded-xl text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-600 transition-colors"
                        >
                          Why this hotel?
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleManualSelect(ranked)}
                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 ${
                          isSelectedHotel
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#4F46E5] hover:bg-indigo-700 text-white'
                        }`}
                      >
                        <CheckCircle2 size={13} />
                        <span>{isSelectedHotel ? 'Selected for Your Trip' : 'Select This Hotel'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedHotelCode(isExpanded ? null : hotel.code)}
                        className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/20 dark:hover:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>
                          {isExpanded ? 'Hide Rooms & Rates' : `View Rooms (${hotel.rooms.length})`}
                        </span>
                        {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Available rooms & CheckRate verification */}
                {isExpanded && (
                  <div className="p-4 md:p-5 space-y-3 border-t border-slate-100 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-900/30">
                      {hotel.rooms.map((room) => (
                        <div
                          key={room.code}
                          className="p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-700 space-y-2.5"
                        >
                          <p className="text-sm font-black text-slate-900 dark:text-white">
                            {room.name}
                          </p>

                          <div className="space-y-2">
                            {room.rates.map((rate) => {
                              const verified = verifiedRates[rate.rateKey];
                              const verifyErr = verifyErrors[rate.rateKey];
                              const activeRate = verified ? verified.rate : rate;
                              const isVerifying = verifyingRateKey === rate.rateKey;

                              return (
                                <div
                                  key={rate.rateKey}
                                  className={`p-3 bg-white dark:bg-slate-800 rounded-xl border text-xs space-y-2 ${
                                    verified
                                      ? 'border-emerald-300 dark:border-emerald-700'
                                      : 'border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  <div className="flex flex-wrap justify-between items-start gap-2">
                                    <div className="space-y-0.5">
                                      <p className="font-bold text-slate-900 dark:text-white">
                                        {activeRate.boardName}
                                      </p>
                                      <p className="text-[10px] text-gray-500 dark:text-gray-400">
                                        Rate Type: <strong>{activeRate.rateType}</strong> • Class: <strong>{activeRate.rateClass}</strong>
                                        {activeRate.allotment !== null ? ` • ${activeRate.allotment} left` : ''}
                                      </p>
                                    </div>
                                    <div className="text-right">
                                      {(() => {
                                        const originalAmt = activeRate.sellingRate ?? activeRate.net;
                                        const conv = formatConverted(originalAmt, activeRate.currency);
                                        return (
                                          <>
                                            <p className="text-base font-black text-indigo-600 dark:text-indigo-400 leading-none">
                                              {formatExactCurrency(conv.displayAmount, conv.displayCurrency)}
                                            </p>
                                            <p className="text-[9px] text-gray-400 mt-0.5">
                                              {activeRate.sellingRate !== null ? 'Selling rate' : 'Net rate'} • total stay
                                            </p>
                                            {conv.isConverted && (
                                              <p className="text-[9px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                Original provider price: {formatExactCurrency(conv.originalAmount, conv.originalCurrency)}
                                              </p>
                                            )}
                                            {conv.rateUnavailable && (
                                              <p className="text-[9px] text-amber-600 dark:text-amber-400 mt-0.5">
                                                Live conversion unavailable — showing {conv.originalCurrency}
                                              </p>
                                            )}
                                          </>
                                        );
                                      })()}
                                    </div>
                                  </div>

                                  {/* Cancellation policies */}
                                  <div className="text-[10px] text-slate-600 dark:text-slate-300">
                                    <strong>Cancellation:</strong>{' '}
                                    {activeRate.rateClass === 'NRF'
                                      ? 'Non-refundable'
                                      : activeRate.cancellationPolicies.length > 0
                                      ? activeRate.cancellationPolicies
                                          .map((p) => {
                                            const conv = formatConverted(p.amount, activeRate.currency);
                                            const primary = formatExactCurrency(conv.displayAmount, conv.displayCurrency);
                                            const orig = conv.isConverted
                                              ? ` (orig. ${formatExactCurrency(conv.originalAmount, conv.originalCurrency)})`
                                              : '';
                                            return `${primary}${orig} from ${formatCancellationDate(p.from)}`;
                                          })
                                          .join(' • ')
                                      : 'Policy not provided — verify rate'}
                                  </div>

                                  {/* Verification status & CheckRate action */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    {verified ? (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-700 dark:text-emerald-400">
                                        <CheckCircle2 size={13} />
                                        Rate Verified via CheckRate ({activeRate.rateType})
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                                        {activeRate.rateType === 'RECHECK'
                                          ? 'Verification required before confirming'
                                          : 'Check live rate & cancellation before booking'}
                                      </span>
                                    )}

                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => handleManualSelect(ranked, room, activeRate)}
                                        className={`px-3 py-1.5 rounded-lg text-[10px] font-black inline-flex items-center gap-1 transition-colors ${
                                          activeSelectedHotel?.rateKey === rate.rateKey
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300'
                                        }`}
                                      >
                                        <CheckCircle2 size={11} />
                                        <span>{activeSelectedHotel?.rateKey === rate.rateKey ? 'Selected Rate' : 'Select Rate'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isVerifying}
                                        onClick={() => handleVerifyRate(rate)}
                                        className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black inline-flex items-center gap-1 disabled:opacity-50"
                                      >
                                        {isVerifying ? (
                                          <>
                                            <Loader2 size={11} className="animate-spin" />
                                            <span>Verifying...</span>
                                          </>
                                        ) : (
                                          <>
                                            <ShieldCheck size={11} />
                                            <span>{verified ? 'Re-verify Rate' : 'Verify Rate'}</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  </div>

                                  {verifyErr && (
                                    <p className="text-[10px] text-red-600 dark:text-red-400 font-semibold">
                                      {verifyErr}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      )}

      {/* Grounded Hotel Recommendation Explanation Modal */}
      {explanationTarget && (
        <ExplanationModal
          isOpen={!!explanationTarget}
          onClose={() => setExplanationTarget(null)}
          itemName={explanationTarget.hotel.name}
          itemIcon="activity"
          title="Why this hotel?"
          explanation={buildHotelRecommendationExplanation(
            explanationTarget,
            verifiedRateKeys.has(explanationTarget.bestRate.rateKey)
          )}
        />
      )}
    </div>
  );
};
