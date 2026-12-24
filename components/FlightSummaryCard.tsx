import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Plane,
  Loader2,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Briefcase,
  Clock,
  Info,
  Search,
} from 'lucide-react';
import {
  DestinationContext,
  FlightCabinClass,
  FlightOffer,
  FlightSearchRequest,
} from '../types';
import {
  formatDuffelDuration,
  formatFlightDate,
  formatFlightTime,
  isOfferExpired,
  resolveAirportCode,
  searchFlights,
} from '../services/flightService';
import {
  getAirportDisplayLabel,
  getMultiAirportOptions,
  getSuggestedCitiesForCountry,
} from '../services/airportResolutionService';
import {
  ExchangeRateTable,
  convertProviderAmount,
  formatExactCurrency,
  getExchangeRates,
} from '../services/currencyService';

interface FlightSummaryCardProps {
  originLocationName?: string;
  originContext?: DestinationContext | null;
  destinationLocationName?: string;
  destinationContext?: DestinationContext | null;
  departureDate: string;
  returnDate?: string;
  travelers: number;
  /** Target display currency from the authenticated user's profile */
  targetCurrency?: string;
  initialOffers?: FlightOffer[];
  selectedOfferId?: string;
  onSelectOffer: (offer: FlightOffer) => void;
  onOffersLoaded?: (offers: FlightOffer[]) => void;
}

export const FlightSummaryCard: React.FC<FlightSummaryCardProps> = ({
  originLocationName,
  originContext,
  destinationLocationName,
  destinationContext,
  departureDate,
  returnDate,
  travelers,
  targetCurrency = 'INR',
  initialOffers,
  selectedOfferId,
  onSelectOffer,
  onOffersLoaded,
}) => {
  const effectiveOriginName = originContext?.displayName || originLocationName || '';
  const isCountryOnlyOrigin = Boolean(originContext?.isCountryOnly);
  const effectiveDestName = destinationContext?.displayName || destinationLocationName || '';
  const isCountryOnlyDest = Boolean(destinationContext?.isCountryOnly);

  const [originCode, setOriginCode] = useState<string>(() => {
    if (originContext?.isCountryOnly) return '';
    return originContext?.airportCode || resolveAirportCode(effectiveOriginName) || '';
  });
  const [destCode, setDestCode] = useState<string>(() => {
    if (destinationContext?.isCountryOnly) return '';
    return (
      destinationContext?.airportCode ||
      resolveAirportCode(effectiveDestName) ||
      ''
    );
  });
  const [tripType, setTripType] = useState<'return' | 'one_way'>(
    returnDate ? 'return' : 'one_way'
  );
  const [cabinClass, setCabinClass] = useState<FlightCabinClass>('economy');
  const [maxConnections, setMaxConnections] = useState<string>('');
  const [depDate, setDepDate] = useState<string>(departureDate || '');
  const [retDate, setRetDate] = useState<string>(returnDate || '');

  const [offers, setOffers] = useState<FlightOffer[]>(initialOffers || []);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState<boolean>(
    Boolean(initialOffers && initialOffers.length > 0)
  );
  const [expandedOfferId, setExpandedOfferId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState<boolean>(false);

  // Live exchange-rate tables keyed by provider source currency (re-converts without re-querying Duffel)
  const [fxTables, setFxTables] = useState<Record<string, ExchangeRateTable | null>>({});
  const activeTargetCurrency = (targetCurrency || 'USD').trim().toUpperCase();

  useEffect(() => {
    const sourceCurrencies = new Set<string>();
    for (const offer of offers) {
      if (offer.currency) sourceCurrencies.add(offer.currency.trim().toUpperCase());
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
  }, [offers, activeTargetCurrency, fxTables]);

  const formatConvertedOfferPrice = useCallback(
    (amount: number, sourceCurrency: string) => {
      const src = (sourceCurrency || 'USD').trim().toUpperCase();
      return convertProviderAmount(amount, src, activeTargetCurrency, fxTables[src] || null);
    },
    [activeTargetCurrency, fxTables]
  );

  const lastAutoSearchKeyRef = useRef<string | null>(null);
  const searchRequestIdRef = useRef<number>(0);
  const prevOriginIdentityRef = useRef<string>(effectiveOriginName);
  const prevDestIdentityRef = useRef<string>(effectiveDestName);

  // Sync origin airport independently from authoritative originContext — never overwrites destination
  useEffect(() => {
    const originChanged = prevOriginIdentityRef.current !== effectiveOriginName;
    prevOriginIdentityRef.current = effectiveOriginName;

    if (originChanged) {
      searchRequestIdRef.current += 1;
      lastAutoSearchKeyRef.current = null;
      setOffers([]);
      setHasSearched(false);
      setError(null);
    }

    if (isCountryOnlyOrigin) {
      setOriginCode('');
      setShowFilters(true);
      return;
    }

    const resolvedOrigin =
      originContext?.airportCode ||
      resolveAirportCode(effectiveOriginName) ||
      '';

    if (resolvedOrigin) {
      setOriginCode(resolvedOrigin);
    } else if (originChanged) {
      setOriginCode('');
      setShowFilters(true);
    }
  }, [effectiveOriginName, isCountryOnlyOrigin, originContext?.airportCode]);

  // Sync destination airport from authoritative DestinationContext
  // Clears stale destCode/offers whenever destination changes; never guesses country-only airports
  useEffect(() => {
    const destChanged = prevDestIdentityRef.current !== effectiveDestName;
    prevDestIdentityRef.current = effectiveDestName;

    if (destChanged) {
      searchRequestIdRef.current += 1; // Invalidate any in-flight flight search
      lastAutoSearchKeyRef.current = null;
      setOffers([]);
      setHasSearched(false);
      setError(null);
    }

    if (isCountryOnlyDest) {
      setDestCode('');
      setShowFilters(true);
      return;
    }

    const resolvedDest =
      destinationContext?.airportCode ||
      resolveAirportCode(effectiveDestName) ||
      '';

    if (resolvedDest) {
      setDestCode(resolvedDest);
    } else if (destChanged) {
      setDestCode('');
      setShowFilters(true);
    }
  }, [effectiveDestName, isCountryOnlyDest, destinationContext?.airportCode]);

  useEffect(() => {
    if (departureDate) setDepDate(departureDate);
    if (returnDate) {
      setRetDate(returnDate);
      setTripType('return');
    }
  }, [departureDate, returnDate]);

  useEffect(() => {
    if (initialOffers && initialOffers.length > 0 && offers.length === 0) {
      setOffers(initialOffers);
      setHasSearched(true);
    }
  }, [initialOffers]);

  const executeSearch = useCallback(
    async (
      params: {
        origin: string;
        destination: string;
        dep: string;
        ret?: string;
        type: 'return' | 'one_way';
        cabin: FlightCabinClass;
        maxConn: string;
      },
      skipCache = false
    ) => {
      const cleanOrigin = params.origin.trim().toUpperCase();
      const cleanDest = params.destination.trim().toUpperCase();

      if (!/^[A-Z]{3}$/.test(cleanOrigin) || !/^[A-Z]{3}$/.test(cleanDest)) {
        setError(
          'Please select a valid departure and destination city above to find live flights.'
        );
        setShowFilters(true);
        return;
      }

      if (cleanOrigin === cleanDest) {
        setError('Origin and destination airports must be different.');
        setShowFilters(true);
        return;
      }

      if (!params.dep) {
        setError('Please select a departure date.');
        setShowFilters(true);
        return;
      }

      if (params.type === 'return' && (!params.ret || params.ret < params.dep)) {
        setError('Return date must be on or after the departure date.');
        setShowFilters(true);
        return;
      }

      const passengerCount = Math.min(Math.max(Number(travelers) || 1, 1), 9);
      const request: FlightSearchRequest = {
        origin: cleanOrigin,
        destination: cleanDest,
        departureDate: params.dep,
        ...(params.type === 'return' && params.ret ? { returnDate: params.ret } : {}),
        passengers: Array.from({ length: passengerCount }, () => ({ type: 'adult' as const })),
        cabinClass: params.cabin,
        ...(params.maxConn !== '' ? { maxConnections: Number(params.maxConn) } : {}),
      };

      setLoading(true);
      setError(null);
      setHasSearched(true);
      const requestId = ++searchRequestIdRef.current;

      try {
        const response = await searchFlights(request, { skipCache });
        // Ignore stale response if a newer search or destination change occurred
        if (requestId !== searchRequestIdRef.current) return;
        setOffers(response.offers);
        if (onOffersLoaded) {
          onOffersLoaded(response.offers);
        }
        // Automatically select first valid non-expired offer if none selected
        const firstValid = response.offers.find((o) => !isOfferExpired(o));
        if (firstValid && !selectedOfferId) {
          onSelectOffer(firstValid);
        }
      } catch (err: any) {
        if (requestId !== searchRequestIdRef.current) return;
        setOffers([]);
        setError(
          err?.message || 'Unable to fetch flights from Duffel right now. Please try again.'
        );
      } finally {
        if (requestId === searchRequestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [travelers, selectedOfferId, onSelectOffer, onOffersLoaded]
  );

  // Automatic initial search once valid IATA codes + departure date exist (prevents duplicates via ref)
  useEffect(() => {
    if (initialOffers && initialOffers.length > 0) return;
    if (!/^[A-Z]{3}$/.test(originCode) || !/^[A-Z]{3}$/.test(destCode) || !depDate) {
      return;
    }
    const key = `${originCode}|${destCode}|${depDate}|${tripType === 'return' ? retDate : ''}|${travelers}|${cabinClass}`;
    if (lastAutoSearchKeyRef.current === key) return;
    lastAutoSearchKeyRef.current = key;

    executeSearch({
      origin: originCode,
      destination: destCode,
      dep: depDate,
      ret: tripType === 'return' ? retDate : undefined,
      type: tripType,
      cabin: cabinClass,
      maxConn: maxConnections,
    });
  }, [originCode, destCode, depDate, retDate, tripType, travelers, cabinClass, maxConnections, initialOffers, executeSearch]);

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch(
      {
        origin: originCode,
        destination: destCode,
        dep: depDate,
        ret: tripType === 'return' ? retDate : undefined,
        type: tripType,
        cabin: cabinClass,
        maxConn: maxConnections,
      },
      true
    );
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-4 rounded-[1.5rem] border border-slate-100 dark:border-slate-700 shadow-sm">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Plane className="text-[#4F46E5] shrink-0" size={20} />
          <h3 className="text-base font-black text-slate-900 dark:text-white truncate">
            Flight Summary
          </h3>
          <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-[#EEF2FF] text-[#4F46E5] dark:bg-indigo-900/40 dark:text-indigo-300 shrink-0">
            Duffel Test API
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowFilters((prev) => !prev)}
          className="text-[11px] font-bold text-[#4F46E5] dark:text-indigo-400 hover:underline flex items-center gap-1 shrink-0"
        >
          {showFilters ? 'Hide Search' : 'Edit Search'}
          {showFilters ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {/* Human-readable city picker for country-only origin/destination (e.g. Nigeria, Malaysia) */}
      {(isCountryOnlyOrigin && !/^[A-Z]{3}$/.test(originCode)) && (
        <div className="mb-3 p-3.5 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800 rounded-2xl space-y-2">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
            Which city in {effectiveOriginName} are you departing from?
          </p>
          <div className="flex flex-wrap gap-2">
            {getSuggestedCitiesForCountry(originContext?.countryCode).map((c) => (
              <button
                key={c.airportCode}
                type="button"
                onClick={() => {
                  setOriginCode(c.airportCode);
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

      {(isCountryOnlyDest && !/^[A-Z]{3}$/.test(destCode)) && (
        <div className="mb-3 p-3.5 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800 rounded-2xl space-y-2">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
            Which city in {effectiveDestName} would you like to fly to?
          </p>
          <div className="flex flex-wrap gap-2">
            {getSuggestedCitiesForCountry(destinationContext?.countryCode).map((c) => (
              <button
                key={c.airportCode}
                type="button"
                onClick={() => {
                  setDestCode(c.airportCode);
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

      {/* Compact inline flight search controls (human-readable airport names) */}
      {showFilters && (
        <form
          onSubmit={handleManualSearch}
          className="mb-4 p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <div>
              <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                Departure Airport
              </label>
              {getMultiAirportOptions(effectiveOriginName).length > 1 ? (
                <select
                  value={originCode}
                  onChange={(e) => setOriginCode(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                >
                  {getMultiAirportOptions(effectiveOriginName).map((opt) => (
                    <option key={opt.iataCode} value={opt.iataCode}>
                      {opt.airportName} ({opt.iataCode})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={originCode ? getAirportDisplayLabel(originCode) : ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    const resolved = resolveAirportCode(val);
                    setOriginCode(resolved || val.toUpperCase().slice(0, 3));
                  }}
                  placeholder={effectiveOriginName || 'Departure city'}
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              )}
            </div>
            <div>
              <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                Destination Airport
              </label>
              {getMultiAirportOptions(effectiveDestName).length > 1 ? (
                <select
                  value={destCode}
                  onChange={(e) => setDestCode(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                >
                  {getMultiAirportOptions(effectiveDestName).map((opt) => (
                    <option key={opt.iataCode} value={opt.iataCode}>
                      {opt.airportName} ({opt.iataCode})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={destCode ? getAirportDisplayLabel(destCode) : ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    const resolved = resolveAirportCode(val);
                    setDestCode(resolved || val.toUpperCase().slice(0, 3));
                  }}
                  placeholder={effectiveDestName || 'Destination city'}
                  className="w-full px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              )}
            </div>
            <div>
              <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                Trip Type
              </label>
              <select
                value={tripType}
                onChange={(e) => setTripType(e.target.value as 'return' | 'one_way')}
                className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
              >
                <option value="return">Return</option>
                <option value="one_way">One-Way</option>
              </select>
            </div>
            <div>
              <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                Cabin
              </label>
              <select
                value={cabinClass}
                onChange={(e) => setCabinClass(e.target.value as FlightCabinClass)}
                className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
              >
                <option value="economy">Economy</option>
                <option value="premium_economy">Premium Economy</option>
                <option value="business">Business</option>
                <option value="first">First</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
            <div>
              <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                Departure
              </label>
              <input
                type="date"
                value={depDate}
                onChange={(e) => setDepDate(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
              />
            </div>
            {tripType === 'return' && (
              <div>
                <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                  Return
                </label>
                <input
                  type="date"
                  value={retDate}
                  min={depDate}
                  onChange={(e) => setRetDate(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
            )}
            <div>
              <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">
                Max Stops
              </label>
              <select
                value={maxConnections}
                onChange={(e) => setMaxConnections(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
              >
                <option value="">Any</option>
                <option value="0">Non-stop</option>
                <option value="1">Max 1 stop</option>
                <option value="2">Max 2 stops</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-3 py-1.5 bg-[#4F46E5] hover:bg-indigo-700 text-white rounded-lg text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Search size={13} /> Search Flights
            </button>
          </div>
        </form>
      )}

      {/* Loading state */}
      {loading && (
        <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-center">
          <Loader2 size={28} className="text-[#4F46E5] animate-spin" />
          <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
            Searching real flight offers via Duffel API...
          </p>
          <p className="text-[10px] text-gray-400">
            {originCode || '—'} → {destCode || '—'} • {travelers} traveler{travelers > 1 ? 's' : ''} • {cabinClass.replace('_', ' ')}
          </p>
        </div>
      )}

      {/* Error state — never shows fake flights */}
      {!loading && error && (
        <div className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/40 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-red-600 dark:text-red-400 text-xs font-semibold">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() =>
              executeSearch(
                {
                  origin: originCode,
                  destination: destCode,
                  dep: depDate,
                  ret: tripType === 'return' ? retDate : undefined,
                  type: tripType,
                  cabin: cabinClass,
                  maxConn: maxConnections,
                },
                true
              )
            }
            className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-300 rounded-lg text-[11px] font-black flex items-center gap-1.5 shrink-0 self-start sm:self-center"
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      )}

      {/* Missing IATA / country-only prompt when not yet searched */}
      {!loading && !error && !hasSearched && offers.length === 0 && (
        <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-700 text-center space-y-2">
          <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
            {isCountryOnlyOrigin && !/^[A-Z]{3}$/.test(originCode)
              ? `Select a departure city in ${effectiveOriginName} above to find live flights.`
              : isCountryOnlyDest && !/^[A-Z]{3}$/.test(destCode)
              ? `Select a destination city in ${effectiveDestName} above to find live flights.`
              : !/^[A-Z]{3}$/.test(originCode)
              ? 'Choose your departure city to automatically match the nearest airport.'
              : !/^[A-Z]{3}$/.test(destCode)
              ? 'Choose your destination city to automatically match the nearest airport.'
              : 'Click Search Flights to load live offers from Duffel.'}
          </p>
          <button
            type="button"
            onClick={() => setShowFilters(true)}
            className="px-3 py-1.5 bg-[#4F46E5] text-white rounded-lg text-xs font-black inline-flex items-center gap-1.5"
          >
            <Search size={12} /> Search Flights
          </button>
        </div>
      )}

      {/* Zero offers returned */}
      {!loading && !error && hasSearched && offers.length === 0 && (
        <div className="p-6 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-700 text-center space-y-2">
          <Plane size={22} className="mx-auto text-gray-300 dark:text-slate-600" />
          <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
            No flights found for your selected dates and route. Try changing your search.
          </p>
        </div>
      )}

      {/* Real Duffel offers list */}
      {!loading && !error && offers.length > 0 && (
        <div className="space-y-5">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 px-1">
            <span>
              Showing {offers.length} separate flight offer{offers.length === 1 ? '' : 's'}
            </span>
            {selectedOfferId && (
              <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 size={12} /> Offer selected
              </span>
            )}
          </div>

          {offers.map((offer, offerIdx) => {
            const expired = isOfferExpired(offer);
            const isSelected = offer.id === selectedOfferId;
            const isExpanded = expandedOfferId === offer.id;

            return (
              <div
                key={offer.id}
                className={`bg-white dark:bg-slate-900 rounded-2xl border-2 transition-all relative overflow-hidden shadow-sm hover:shadow-md ${
                  isSelected
                    ? 'border-[#4F46E5] ring-2 ring-indigo-500/20'
                    : 'border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-700'
                } ${expired ? 'opacity-65' : ''}`}
              >
                {/* Distinct per-flight option strip */}
                <div
                  className={`px-4 py-1.5 flex items-center justify-between text-[10px] font-black uppercase tracking-wider border-b ${
                    isSelected
                      ? 'bg-[#EEF2FF] dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                      : 'bg-slate-100/90 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-slate-700'
                  }`}
                >
                  <span>Flight Option {offerIdx + 1}</span>
                  {isSelected ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 size={11} /> Selected
                    </span>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500 font-bold normal-case">
                      {offer.airlineName}
                    </span>
                  )}
                </div>

                <div className="p-4 md:p-5">
                {/* Offer header */}
                <div className="flex flex-wrap justify-between items-start gap-2 mb-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 bg-white rounded-xl p-1.5 shadow-sm border border-gray-100 flex items-center justify-center overflow-hidden shrink-0">
                      {offer.airlineLogo ? (
                        <img
                          src={offer.airlineLogo}
                          alt={offer.airlineName}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <Plane size={20} className="text-[#4F46E5]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-black text-base text-slate-900 dark:text-white leading-tight truncate">
                        {offer.airlineName}
                      </h4>
                      <p className="text-[10px] font-bold text-gray-400 mt-0.5 uppercase tracking-wider truncate">
                        {offer.slices[0]?.segments[0]?.flightNumber || 'Not provided'}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {(() => {
                      const conv = formatConvertedOfferPrice(offer.totalAmount, offer.currency);
                      return (
                        <>
                          <p className="text-lg font-black text-[#4F46E5] dark:text-indigo-400 leading-none">
                            {formatExactCurrency(conv.displayAmount, conv.displayCurrency)}
                          </p>
                          <p className="text-[9px] font-bold text-gray-400 uppercase mt-1">
                            Total ({travelers} pax)
                          </p>
                          {conv.isConverted && (
                            <p className="text-[9px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Orig: {formatExactCurrency(conv.originalAmount, conv.originalCurrency)}
                            </p>
                          )}
                          {conv.rateUnavailable && (
                            <p className="text-[9px] text-amber-600 dark:text-amber-400 mt-0.5">
                              Showing {conv.originalCurrency}
                            </p>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Slices (outbound / return / connecting) */}
                <div className="space-y-3">
                  {offer.slices.map((slice) => {
                    const isOutbound = slice.direction === 'outbound';
                    const stopsLabel =
                      slice.stops === 0
                        ? 'Non-stop'
                        : `${slice.stops} stop${slice.stops > 1 ? 's' : ''}`;

                    return (
                      <div
                        key={slice.id}
                        className="p-3 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${
                              isOutbound
                                ? 'bg-[#EEF2FF] text-[#4F46E5]'
                                : 'bg-[#F5F3FF] text-[#7C3AED]'
                            }`}
                          >
                            {slice.direction}
                          </span>
                          <span className="text-[10px] font-bold text-gray-400">
                            {formatFlightDate(slice.departureTime)} • {stopsLabel}
                          </span>
                        </div>

                        <div className="flex items-center justify-between relative mb-2 px-1">
                          <div className="z-10 pr-3">
                            <p className="text-xl font-black text-[#0F172A] dark:text-white tracking-tighter">
                              {slice.originCode}
                            </p>
                            <p className="text-[10px] font-bold text-[#4F46E5]">
                              {formatFlightTime(slice.departureTime)}
                            </p>
                          </div>

                          <div className="flex-1 relative flex flex-col items-center min-w-0">
                            <div className="w-full h-[2px] border-t-2 border-dashed border-gray-300 relative flex items-center justify-center">
                              <div className="absolute left-0 -top-[3px] w-2 h-2 rounded-full bg-gray-300" />
                              <Plane
                                size={14}
                                className="text-gray-400 absolute bg-white dark:bg-slate-800 px-0.5"
                              />
                              <div className="absolute right-0 -top-[3px] w-2 h-2 rounded-full bg-gray-300" />
                            </div>
                            <div className="mt-3 px-2.5 py-0.5 bg-slate-50 dark:bg-slate-900 border border-gray-100 dark:border-slate-700 rounded-full">
                              <p className="text-[9px] font-black text-gray-500 whitespace-nowrap">
                                Duration: {formatDuffelDuration(slice.duration)}
                              </p>
                            </div>
                          </div>

                          <div className="z-10 pl-3 text-right">
                            <p className="text-xl font-black text-[#0F172A] dark:text-white tracking-tighter">
                              {slice.destinationCode}
                            </p>
                            <p className="text-[10px] font-bold text-[#4F46E5]">
                              {formatFlightTime(slice.arrivalTime)}
                            </p>
                          </div>
                        </div>

                        {/* Operating carrier summary for each segment (Duffel requirement) */}
                        <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-700 space-y-1">
                          {slice.segments.map((seg) => (
                            <div
                              key={seg.id}
                              className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-600 dark:text-slate-300"
                            >
                              <span className="font-bold">
                                Operated by <strong className="text-slate-900 dark:text-white">{seg.operatingCarrierName}</strong> ({seg.flightNumber})
                              </span>
                              <span className="text-gray-400">
                                {seg.originCode} → {seg.destinationCode}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Offer actions & expiry warning */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedOfferId(isExpanded ? null : offer.id)}
                    className="text-[11px] font-bold text-[#4F46E5] dark:text-indigo-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Info size={12} /> {isExpanded ? 'Hide Details' : 'Flight Details'}
                  </button>

                  <div className="flex items-center gap-2">
                    {expired ? (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                        Expired
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectOffer(offer)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all ${
                          isSelected
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#4F46E5] hover:bg-indigo-700 text-white'
                        }`}
                      >
                        {isSelected ? 'Selected' : 'Select Flight'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Expanded segment details */}
                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-3 text-[11px]">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600 dark:text-slate-300">
                      <div className="flex items-start gap-1.5">
                        <Briefcase size={13} className="mt-0.5 text-[#4F46E5] shrink-0" />
                        <span>
                          <strong>Fare Conditions:</strong> {offer.fareConditions}
                        </span>
                      </div>
                      <div className="flex items-start gap-1.5">
                        <Clock size={13} className="mt-0.5 text-[#4F46E5] shrink-0" />
                        <span>
                          <strong>Offer Expires:</strong>{' '}
                          {offer.expiresAt
                            ? `${formatFlightDate(offer.expiresAt)} ${formatFlightTime(offer.expiresAt)}`
                            : 'Not provided'}
                        </span>
                      </div>
                    </div>

                    {offer.slices.map((slice) =>
                      slice.segments.map((seg, segIdx) => (
                        <div
                          key={seg.id}
                          className="p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 space-y-1 text-[10px]"
                        >
                          <p className="font-black text-slate-900 dark:text-white uppercase tracking-wide">
                            {slice.direction} Segment {segIdx + 1}: {seg.originName} ({seg.originCode}) → {seg.destinationName} ({seg.destinationCode})
                          </p>
                          <p className="text-slate-600 dark:text-slate-300">
                            <strong>Operating Carrier:</strong> {seg.operatingCarrierName} •{' '}
                            <strong>Marketing Carrier:</strong> {seg.marketingCarrierName} •{' '}
                            <strong>Flight:</strong> {seg.flightNumber}
                          </p>
                          <p className="text-slate-600 dark:text-slate-300">
                            <strong>Aircraft:</strong> {seg.aircraft} •{' '}
                            <strong>Duration:</strong> {formatDuffelDuration(seg.duration)} •{' '}
                            <strong>Baggage:</strong> {seg.baggageAllowance}
                          </p>
                        </div>
                      ))
                    )}

                    <p className="text-[9px] text-gray-400 font-mono truncate">
                      Duffel Offer ID: {offer.id}
                    </p>
                  </div>
                )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
