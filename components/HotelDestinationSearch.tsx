import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  MapPin,
  Globe,
  Loader2,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  X,
} from 'lucide-react';
import { HotelDestination } from '../types';
import {
  HOTEL_COUNTRY_OPTIONS,
  fetchHotelDestinations,
  filterDestinations,
  getCountryName,
} from '../services/hotelDestinationService';

interface HotelDestinationSearchProps {
  defaultCountryCode?: string;
  selectedDestination?: HotelDestination | null;
  onSelect: (destination: HotelDestination | null) => void;
  className?: string;
}

const PAGE_SIZE = 500;
const MAX_VISIBLE_SUGGESTIONS = 50;

export const HotelDestinationSearch: React.FC<HotelDestinationSearchProps> = ({
  defaultCountryCode = 'AE',
  selectedDestination = null,
  onSelect,
  className = '',
}) => {
  const [countryCode, setCountryCode] = useState<string>(defaultCountryCode);
  const [searchText, setSearchText] = useState<string>(selectedDestination?.name || '');
  const [debouncedQuery, setDebouncedQuery] = useState<string>('');
  const [destinations, setDestinations] = useState<HotelDestination[]>([]);
  const [totalAvailable, setTotalAvailable] = useState<number>(0);
  const [loadedTo, setLoadedTo] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement>(null);

  // Sync input if parent updates selected destination
  useEffect(() => {
    if (selectedDestination) {
      setSearchText(selectedDestination.name);
      if (selectedDestination.countryCode) {
        setCountryCode(selectedDestination.countryCode);
      }
    }
  }, [selectedDestination]);

  // Debounce search text for smooth filtering
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchText);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchText]);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const loadDestinations = async (targetCountry: string, skipCache = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchHotelDestinations({
        countryCode: targetCountry,
        from: 1,
        to: PAGE_SIZE,
        skipCache,
      });
      setDestinations(res.destinations);
      setTotalAvailable(res.total);
      setLoadedTo(res.to);
    } catch (err: any) {
      setDestinations([]);
      setTotalAvailable(0);
      setLoadedTo(0);
      setError(err?.message || 'Unable to load hotel destinations. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Fetch official destinations when country changes
  useEffect(() => {
    loadDestinations(countryCode);
  }, [countryCode]);

  const handleLoadMore = async () => {
    if (loadingMore || loadedTo >= totalAvailable) return;
    setLoadingMore(true);
    setError(null);
    const nextFrom = loadedTo + 1;
    const nextTo = Math.min(loadedTo + PAGE_SIZE, totalAvailable);
    try {
      const res = await fetchHotelDestinations({
        countryCode,
        from: nextFrom,
        to: nextTo,
      });
      setDestinations((prev) => {
        const seen = new Set(prev.map((d) => d.code));
        const merged = [...prev];
        for (const d of res.destinations) {
          if (!seen.has(d.code)) {
            merged.push(d);
            seen.add(d.code);
          }
        }
        return merged.sort((a, b) => a.name.localeCompare(b.name));
      });
      setLoadedTo(nextTo);
    } catch (err: any) {
      setError(err?.message || 'Unable to load more destinations.');
    } finally {
      setLoadingMore(false);
    }
  };

  const filtered = useMemo(
    () => filterDestinations(destinations, debouncedQuery),
    [destinations, debouncedQuery]
  );

  const visibleSuggestions = filtered.slice(0, MAX_VISIBLE_SUGGESTIONS);

  const handleSelectDestination = (dest: HotelDestination) => {
    setSearchText(dest.name);
    setIsDropdownOpen(false);
    onSelect(dest);
  };

  const handleClear = () => {
    setSearchText('');
    setDebouncedQuery('');
    onSelect(null);
    setIsDropdownOpen(true);
  };

  return (
    <div ref={containerRef} className={`w-full space-y-2.5 ${className}`}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {/* Country selector */}
        <div className="relative">
          <Globe
            size={16}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <select
            aria-label="Select country"
            value={countryCode}
            onChange={(e) => {
              setCountryCode(e.target.value);
              setSearchText('');
              setDebouncedQuery('');
              onSelect(null);
              setIsDropdownOpen(true);
            }}
            className="w-full pl-9 pr-3 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
          >
            {HOTEL_COUNTRY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>
        </div>

        {/* Destination search input */}
        <div className="relative sm:col-span-2">
          <Search
            size={16}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            value={searchText}
            onFocus={() => setIsDropdownOpen(true)}
            onChange={(e) => {
              setSearchText(e.target.value);
              setIsDropdownOpen(true);
            }}
            placeholder="Where do you want to stay?"
            className="w-full pl-10 pr-10 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
          />
          {loading ? (
            <Loader2
              size={16}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-indigo-500 animate-spin"
            />
          ) : searchText ? (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear destination"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X size={15} />
            </button>
          ) : null}

          {/* Suggestions dropdown */}
          {isDropdownOpen && !loading && !error && (
            <div className="absolute z-40 left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-xl max-h-64 overflow-y-auto">
              {visibleSuggestions.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  {destinations.length === 0
                    ? `No synced destinations found yet for ${getCountryName(countryCode)}. Run the destination sync job to populate local records.`
                    : `No destinations found in ${getCountryName(countryCode)}${debouncedQuery ? ` matching "${debouncedQuery}"` : ''}.`}
                </div>
              ) : (
                <>
                  <ul className="divide-y divide-gray-100 dark:divide-slate-800">
                    {visibleSuggestions.map((dest) => {
                      const isSelected = selectedDestination?.code === dest.code;
                      return (
                        <li key={dest.code}>
                          <button
                            type="button"
                            onClick={() => handleSelectDestination(dest)}
                            className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors ${
                              isSelected ? 'bg-indigo-50/70 dark:bg-slate-800/80' : ''
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <MapPin size={14} className="text-indigo-500 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {dest.name}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {getCountryName(dest.countryCode)}
                                </p>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-mono font-bold shrink-0">
                              {dest.code}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {loadedTo < totalAvailable && (
                    <div className="p-2 border-t border-gray-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={handleLoadMore}
                        disabled={loadingMore}
                        className="w-full py-2 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-800 rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {loadingMore ? (
                          <>
                            <Loader2 size={13} className="animate-spin" />
                            <span>Loading more destinations...</span>
                          </>
                        ) : (
                          <span>
                            Load more ({destinations.length} of {totalAvailable})
                          </span>
                        )}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Selected official destination code badge */}
      {selectedDestination && (
        <div className="flex items-center justify-between px-3 py-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs">
          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-semibold min-w-0">
            <CheckCircle2 size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate">
              {selectedDestination.name}, {getCountryName(selectedDestination.countryCode)}
            </span>
          </div>
          <span className="px-2 py-0.5 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-md font-mono font-black text-[10px] text-emerald-700 dark:text-emerald-300 shrink-0">
            {selectedDestination.code}
          </span>
        </div>
      )}

      {/* Error state with Retry */}
      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-center justify-between gap-2 text-xs text-red-700 dark:text-red-300">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadDestinations(countryCode, true)}
            className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-700 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0"
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      )}
    </div>
  );
};
