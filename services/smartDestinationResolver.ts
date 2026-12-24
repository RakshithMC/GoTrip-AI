/**
 * GoTrip AI — Smart Destination Resolution Engine
 *
 * Unified, cached, deduplicated destination resolver that connects:
 * - Authoritative planner locations (`PlannedLocation`)
 * - Shared `DestinationContext` (`services/destinationContext.ts`)
 * - Airport resolution (`services/airportResolutionService.ts` + `services/flightService.ts`)
 * - Hotelbeds destination lookup (`services/hotelAvailabilityService.ts` → `public.hotelbeds_destinations`)
 *
 * STRICT RULES:
 * - Never fabricates IATA airport codes or Hotelbeds destination codes.
 * - Never auto-selects a city or airport for country-only destinations.
 * - Never caches failed or ambiguous results indefinitely.
 * - Deduplicates concurrent in-flight lookups for the same destination key.
 * - Preserves Supabase auth, RLS, and server-side provider credentials.
 */

import { PlannedLocation } from '../types';
import { buildDestinationContext } from './destinationContext';
import {
  CountryCityOption,
  getSuggestedCitiesForCountry,
  resolveAirportForLocation,
} from './airportResolutionService';
import { resolveHotelbedsDestinationCode } from './hotelAvailabilityService';

export type SmartResolutionStatus =
  | 'resolved'
  | 'city_selection_required'
  | 'airport_selection_required'
  | 'hotel_destination_unavailable'
  | 'not_found';

export interface AirportOption {
  iataCode: string;
  airportName: string;
  cityName: string;
  countryName: string;
  latitude?: number;
  longitude?: number;
}

export interface ResolvedDestination {
  displayName: string;
  cityName?: string;
  countryName: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  placeId?: string;
  isCountryOnly: boolean;
  airportOptions: AirportOption[];
  selectedAirport?: AirportOption;
  suggestedCities: CountryCityOption[];
  hotelDestinationCode?: string;
  hotelDestinationName?: string;
  resolutionStatus: SmartResolutionStatus;
  message: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes for successful resolutions only

interface CacheEntry {
  value: ResolvedDestination;
  storedAt: number;
}

const resolutionCache = new Map<string, CacheEntry>();
const inFlightResolutions = new Map<string, Promise<ResolvedDestination>>();

function makeCacheKey(
  location?: PlannedLocation | null,
  fallbackName?: string,
  includeHotelLookup = true
): string {
  const name = (location?.name || fallbackName || '').trim().toLowerCase();
  const code = (location?.airportCode || '').trim().toUpperCase();
  const lat = typeof location?.lat === 'number' ? location.lat.toFixed(3) : '';
  const lng = typeof location?.lng === 'number' ? location.lng.toFixed(3) : '';
  return `${name}|${code}|${lat},${lng}|hotel:${includeHotelLookup ? '1' : '0'}`;
}

export function clearSmartDestinationCache(): void {
  resolutionCache.clear();
}

/**
 * Resolves a customer-entered location into structured flight & hotel metadata.
 * Successful resolutions are cached briefly; failed/ambiguous lookups are never cached.
 */
export async function resolveSmartDestination(
  location?: PlannedLocation | null,
  fallbackName?: string,
  options?: { includeHotelLookup?: boolean; skipCache?: boolean }
): Promise<ResolvedDestination> {
  const includeHotelLookup = options?.includeHotelLookup !== false;
  const key = makeCacheKey(location, fallbackName, includeHotelLookup);

  if (!options?.skipCache) {
    const cached = resolutionCache.get(key);
    if (cached && Date.now() - cached.storedAt < CACHE_TTL_MS) {
      return cached.value;
    }
    const existing = inFlightResolutions.get(key);
    if (existing) {
      return existing;
    }
  }

  const work = (async (): Promise<ResolvedDestination> => {
    const ctx = buildDestinationContext(location, fallbackName);
    if (!ctx) {
      return {
        displayName: '',
        countryName: '',
        isCountryOnly: false,
        airportOptions: [],
        suggestedCities: [],
        resolutionStatus: 'not_found',
        message: 'Please select a departure or destination city.',
      };
    }

    // 1. Country-only destination: NEVER pick a city or airport automatically
    if (ctx.isCountryOnly) {
      const suggestedCities = getSuggestedCitiesForCountry(ctx.countryCode);
      return {
        displayName: ctx.displayName,
        countryName: ctx.countryName || ctx.displayName,
        countryCode: ctx.countryCode,
        latitude: location?.lat,
        longitude: location?.lng,
        placeId: ctx.placeId,
        isCountryOnly: true,
        airportOptions: [],
        suggestedCities,
        resolutionStatus: 'city_selection_required',
        message: `Select a city in ${ctx.displayName} to search flights and hotels.`,
      };
    }

    // 2. Airport resolution (never fabricates IATA codes)
    const airportRes = resolveAirportForLocation({
      displayName: ctx.displayName,
      countryCode: ctx.countryCode,
      isCountryOnly: false,
      explicitAirportCode: ctx.airportCode,
      lat: location?.lat,
      lng: location?.lng,
    });

    const airportOptions: AirportOption[] = airportRes.options.map((a) => ({
      iataCode: a.iataCode,
      airportName: a.airportName,
      cityName: a.city,
      countryName: a.country || ctx.countryName || '',
    }));

    const selectedAirport: AirportOption | undefined = airportRes.selectedAirport
      ? {
          iataCode: airportRes.selectedAirport.iataCode,
          airportName: airportRes.selectedAirport.airportName,
          cityName: airportRes.selectedAirport.city,
          countryName: airportRes.selectedAirport.country || ctx.countryName || '',
        }
      : undefined;

    // 3. Hotelbeds destination lookup (authenticated Supabase table primary source)
    let hotelDestinationCode = ctx.hotelDestinationCode;
    let hotelDestinationName: string | undefined;

    if (includeHotelLookup && !hotelDestinationCode) {
      const lookupQuery =
        ctx.cityName && ctx.countryCode
          ? `${ctx.cityName}, ${ctx.countryCode}`
          : ctx.displayName;
      const resolvedHotel = await resolveHotelbedsDestinationCode(lookupQuery);
      if (resolvedHotel) {
        hotelDestinationCode = resolvedHotel.code;
        hotelDestinationName = `${resolvedHotel.name}, ${resolvedHotel.countryCode}`;
      }
    }

    // 4. Determine overall status honestly
    let resolutionStatus: SmartResolutionStatus;
    let message: string;

    if (!selectedAirport && airportOptions.length === 0) {
      resolutionStatus = 'not_found';
      message = `We couldn't find an airport for "${ctx.displayName}". Please choose a nearby city.`;
    } else if (airportOptions.length > 1 && !ctx.airportCode) {
      resolutionStatus = 'airport_selection_required';
      message = `Multiple airports serve ${ctx.cityName || ctx.displayName}. Choose the airport you prefer.`;
    } else if (includeHotelLookup && !hotelDestinationCode) {
      resolutionStatus = 'hotel_destination_unavailable';
      message = `Flight search is ready, but hotel availability is currently unavailable for "${ctx.displayName}".`;
    } else {
      resolutionStatus = 'resolved';
      message = `Ready to search flights and hotels for ${ctx.cityName || ctx.displayName}.`;
    }

    const result: ResolvedDestination = {
      displayName: ctx.displayName,
      cityName: ctx.cityName,
      countryName: ctx.countryName || '',
      countryCode: ctx.countryCode,
      latitude: location?.lat,
      longitude: location?.lng,
      placeId: ctx.placeId,
      isCountryOnly: false,
      airportOptions,
      selectedAirport,
      suggestedCities: airportRes.suggestedCities,
      hotelDestinationCode,
      hotelDestinationName,
      resolutionStatus,
      message,
    };

    // Only cache clean successful resolutions
    if (resolutionStatus === 'resolved') {
      resolutionCache.set(key, { value: result, storedAt: Date.now() });
    }

    return result;
  })();

  inFlightResolutions.set(key, work);
  try {
    return await work;
  } finally {
    inFlightResolutions.delete(key);
  }
}
