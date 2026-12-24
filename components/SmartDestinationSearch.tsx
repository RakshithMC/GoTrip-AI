/**
 * GoTrip AI — Reusable Smart Destination Search Component
 *
 * Supports both 'departure' and 'destination' modes with:
 * - Debounced Nominatim search + local caching + stale-response protection
 * - Keyboard navigation (ArrowUp / ArrowDown / Enter / Escape)
 * - Automatic airport resolution (multi-airport display, e.g. Shanghai PVG / SHA)
 * - Independent Hotelbeds destination resolution (only in destination mode)
 * - Country-only city selection prompt (never auto-selects a city for a country)
 * - Customer-friendly messages (no mandatory IATA or Hotelbeds code entry)
 */

import React, { useState, useEffect, useRef } from 'react';
import { MapPin, Search, Loader2, Plane, Hotel, AlertCircle, X } from 'lucide-react';
import { PlannedLocation } from '../types';
import {
  ResolvedDestination,
  resolveSmartDestination,
} from '../services/smartDestinationResolver';

interface SmartDestinationSearchProps {
  mode: 'departure' | 'destination';
  value?: PlannedLocation | null;
  placeholder?: string;
  onSelect: (location: PlannedLocation, resolved: ResolvedDestination) => void;
  className?: string;
}

interface SuggestionItem {
  id: string;
  primaryName: string;
  secondaryName: string;
  isCountry: boolean;
  raw: any;
}

const searchResultCache = new Map<string, SuggestionItem[]>();

export const SmartDestinationSearch: React.FC<SmartDestinationSearchProps> = ({
  mode,
  value,
  placeholder,
  onSelect,
  className = '',
}) => {
  const isDeparture = mode === 'departure';
  const [query, setQuery] = useState(value?.name || '');
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [countryPrompt, setCountryPrompt] = useState<ResolvedDestination | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    setQuery(value?.name || '');
  }, [value?.name]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!isOpen || trimmed.length < 2) {
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    const cached = searchResultCache.get(cacheKey);
    if (cached) {
      setSuggestions(cached);
      setHighlightedIdx(cached.length > 0 ? 0 : -1);
      setError(null);
      return;
    }

    const timer = setTimeout(async () => {
      const reqId = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&q=${encodeURIComponent(trimmed)}`
        );
        if (!res.ok) throw new Error('Search unavailable');
        const data = await res.json();
        if (reqId !== reqIdRef.current) return;

        const seen = new Set<string>();
        const parsed: SuggestionItem[] = [];
        for (const item of Array.isArray(data) ? data : []) {
          const id = String(item.place_id || `${item.lat},${item.lon}`);
          if (seen.has(id)) continue;
          seen.add(id);
          const parts = String(item.display_name || '')
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean);
          const addrType = String(item.addresstype || item.type || '').toLowerCase();
          const isCountry = addrType === 'country';
          parsed.push({
            id,
            primaryName: parts[0] || trimmed,
            secondaryName: parts.slice(1, 4).join(', '),
            isCountry,
            raw: item,
          });
        }
        searchResultCache.set(cacheKey, parsed);
        setSuggestions(parsed);
        setHighlightedIdx(parsed.length > 0 ? 0 : -1);
      } catch {
        if (reqId !== reqIdRef.current) return;
        setError("We're having trouble loading destinations. Please try again.");
        setSuggestions([]);
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query, isOpen]);

  const handlePick = async (item: SuggestionItem) => {
    const addr = item.raw?.address || {};
    const loc: PlannedLocation = {
      name: item.primaryName,
      lat: parseFloat(item.raw.lat),
      lng: parseFloat(item.raw.lon),
      cityName: item.isCountry
        ? undefined
        : addr.city || addr.town || addr.village || addr.municipality || item.primaryName,
      countryName: addr.country || undefined,
      countryCode: addr.country_code ? String(addr.country_code).toUpperCase() : undefined,
      placeId: String(item.raw.place_id || ''),
    };

    setQuery(item.primaryName);
    setIsOpen(false);
    setSuggestions([]);

    const resolved = await resolveSmartDestination(loc, loc.name, {
      includeHotelLookup: !isDeparture,
    });

    if (resolved.resolutionStatus === 'city_selection_required') {
      setCountryPrompt(resolved);
      return;
    }

    setCountryPrompt(null);
    onSelect(
      {
        ...loc,
        airportCode: resolved.selectedAirport?.iataCode,
        hotelDestinationCode: resolved.hotelDestinationCode,
      },
      resolved
    );
  };

  const handleSelectCountryCity = async (city: {
    city: string;
    country: string;
    countryCode: string;
    airportCode: string;
    hotelDestinationCode?: string;
  }) => {
    const loc: PlannedLocation = {
      name: `${city.city}, ${city.country}`,
      lat: 0,
      lng: 0,
      cityName: city.city,
      countryName: city.country,
      countryCode: city.countryCode,
      airportCode: city.airportCode,
      hotelDestinationCode: city.hotelDestinationCode,
    };
    const resolved = await resolveSmartDestination(loc, loc.name, {
      includeHotelLookup: !isDeparture,
    });
    setQuery(loc.name);
    setCountryPrompt(null);
    onSelect(loc, resolved);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) {
      if (e.key === 'Escape') setIsOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((p) => (p + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((p) => (p - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Enter' && highlightedIdx >= 0) {
      e.preventDefault();
      handlePick(suggestions[highlightedIdx]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div className={`relative space-y-2 ${className}`}>
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setCountryPrompt(null);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={
            placeholder || (isDeparture ? 'Enter departure city...' : 'Enter destination city...')
          }
          className="w-full pl-10 pr-10 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500/40"
        />
        {loading ? (
          <Loader2 size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 animate-spin text-indigo-600" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
              setCountryPrompt(null);
              setIsOpen(false);
            }}
            aria-label="Clear search"
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
          >
            <X size={15} />
          </button>
        ) : null}
      </div>

      {isOpen && (suggestions.length > 0 || error || (!loading && query.trim().length >= 2)) && (
        <div className="absolute z-50 left-0 right-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl overflow-hidden max-h-64 overflow-y-auto">
          {error ? (
            <div className="p-3 text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
              <AlertCircle size={14} /> <span>{error}</span>
            </div>
          ) : suggestions.length === 0 ? (
            <div className="p-3 text-xs font-semibold text-slate-500">
              No destinations found for "{query}".
            </div>
          ) : (
            suggestions.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => handlePick(s)}
                className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 border-b last:border-b-0 border-slate-100 dark:border-slate-800 transition-colors ${
                  idx === highlightedIdx
                    ? 'bg-indigo-50 dark:bg-indigo-950/40'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MapPin size={15} className="text-indigo-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{s.primaryName}</p>
                    {s.secondaryName && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{s.secondaryName}</p>
                    )}
                  </div>
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-500">
                  {s.isCountry ? 'Country' : 'City'}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {countryPrompt && (
        <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 rounded-2xl space-y-2">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
            Select a city within {countryPrompt.countryName}:
          </p>
          <div className="flex flex-wrap gap-2">
            {countryPrompt.suggestedCities.map((c) => (
              <button
                key={c.airportCode}
                type="button"
                onClick={() => handleSelectCountryCity(c)}
                className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white hover:bg-[#4F46E5] hover:text-white hover:border-[#4F46E5] transition-colors inline-flex items-center gap-1.5"
              >
                <Plane size={11} /> {c.city}
                {!isDeparture && c.hotelDestinationCode && <Hotel size={11} className="text-emerald-500" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
