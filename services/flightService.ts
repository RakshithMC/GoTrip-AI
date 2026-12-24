import { supabase } from './supabaseClient';
import {
  FlightCabinClass,
  FlightOffer,
  FlightOption,
  FlightSearchRequest,
  FlightSearchResponse,
} from '../types';

export interface FlightServiceError {
  code: string;
  message: string;
  status?: number;
}

const CITY_TO_IATA: Record<string, string> = {
  bangalore: 'BLR',
  bengaluru: 'BLR',
  mumbai: 'BOM',
  bombay: 'BOM',
  delhi: 'DEL',
  'new delhi': 'DEL',
  hyderabad: 'HYD',
  chennai: 'MAA',
  kolkata: 'CCU',
  kochi: 'COK',
  goa: 'GOI',
  pune: 'PNQ',
  ahmedabad: 'AMD',
  jaipur: 'JAI',
  'new york': 'JFK',
  nyc: 'JFK',
  manhattan: 'JFK',
  'los angeles': 'LAX',
  'san francisco': 'SFO',
  chicago: 'ORD',
  miami: 'MIA',
  orlando: 'MCO',
  'las vegas': 'LAS',
  seattle: 'SEA',
  boston: 'BOS',
  washington: 'IAD',
  london: 'LHR',
  paris: 'CDG',
  tokyo: 'HND',
  haneda: 'HND',
  narita: 'NRT',
  osaka: 'KIX',
  dubai: 'DXB',
  'abu dhabi': 'AUH',
  doha: 'DOH',
  singapore: 'SIN',
  sydney: 'SYD',
  melbourne: 'MEL',
  rome: 'FCO',
  milan: 'MXP',
  venice: 'VCE',
  berlin: 'BER',
  munich: 'MUC',
  frankfurt: 'FRA',
  bangkok: 'BKK',
  phuket: 'HKT',
  toronto: 'YYZ',
  vancouver: 'YVR',
  barcelona: 'BCN',
  madrid: 'MAD',
  istanbul: 'IST',
  amsterdam: 'AMS',
  zurich: 'ZRH',
  geneva: 'GVA',
  vienna: 'VIE',
  prague: 'PRG',
  lisbon: 'LIS',
  athens: 'ATH',
  santorini: 'JTR',
  beijing: 'PEK',
  shanghai: 'PVG',
  'hong kong': 'HKG',
  seoul: 'ICN',
  cairo: 'CAI',
  'cape town': 'CPT',
  johannesburg: 'JNB',
  'rio de janeiro': 'GIG',
  'sao paulo': 'GRU',
  'mexico city': 'MEX',
  bali: 'DPS',
  denpasar: 'DPS',
  kuala: 'KUL',
  'kuala lumpur': 'KUL',
  colombo: 'CMB',
  male: 'MLE',
  agra: 'AGR',
  cusco: 'CUZ',
  marrakesh: 'RAK',
  // Additional Indian & UAE airport cities
  mysuru: 'MYQ',
  mysore: 'MYQ',
  mangaluru: 'IXE',
  mangalore: 'IXE',
  coimbatore: 'CJB',
  madurai: 'IXM',
  thiruvananthapuram: 'TRV',
  trivandrum: 'TRV',
  kozhikode: 'CCJ',
  calicut: 'CCJ',
  kannur: 'CNN',
  tiruchirappalli: 'TRZ',
  trichy: 'TRZ',
  lucknow: 'LKO',
  varanasi: 'VNS',
  amritsar: 'ATQ',
  chandigarh: 'IXC',
  srinagar: 'SXR',
  leh: 'IXL',
  dehradun: 'DED',
  indore: 'IDR',
  bhopal: 'BHO',
  nagpur: 'NAG',
  surat: 'STV',
  vadodara: 'BDQ',
  udaipur: 'UDR',
  jodhpur: 'JDH',
  patna: 'PAT',
  ranchi: 'IXR',
  bhubaneswar: 'BBI',
  guwahati: 'GAU',
  raipur: 'RPR',
  visakhapatnam: 'VTZ',
  vizag: 'VTZ',
  vijayawada: 'VGA',
  tirupati: 'TIR',
  hubli: 'HBX',
  hubballi: 'HBX',
  belgaum: 'IXG',
  belagavi: 'IXG',
  bagdogra: 'IXB',
  'port blair': 'IXZ',
  sharjah: 'SHJ',
  'ras al khaimah': 'RKT',
  'al ain': 'AAN',
  fujairah: 'FJR',
};

const IATA_REGEX = /^[A-Z]{3}$/;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes max (also bounded by each offer's expiresAt)

interface CacheEntry {
  response: FlightSearchResponse;
  storedAt: number;
}

const searchCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<FlightSearchResponse>>();

/**
 * Resolves a city/location string (or direct 3-letter IATA code) to a valid uppercase IATA code.
 * Returns null if no reliable IATA code can be determined (never fabricates "XXX").
 */
export function resolveAirportCode(locationName: string | undefined | null): string | null {
  if (!locationName) return null;
  const trimmed = locationName.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'unknown departure' || lower === 'unknown destination' || lower === 'your location') {
    return null;
  }

  // 1. Check explicit parenthesized IATA code, e.g. "Bengaluru (BLR)"
  const parenMatch = trimmed.match(/\(([A-Za-z]{3})\)/);
  if (parenMatch) {
    return parenMatch[1].toUpperCase();
  }

  // 2. Direct 3-letter IATA input
  if (IATA_REGEX.test(trimmed.toUpperCase())) {
    return trimmed.toUpperCase();
  }

  // 3. Match city name before first comma against lookup table
  const primaryPart = trimmed.split(',')[0].trim().toLowerCase();
  if (CITY_TO_IATA[primaryPart]) {
    return CITY_TO_IATA[primaryPart];
  }

  // 4. Substring match on known cities
  const keys = Object.keys(CITY_TO_IATA);
  for (const key of keys) {
    if (primaryPart.includes(key) || trimmed.toLowerCase().includes(key)) {
      return CITY_TO_IATA[key];
    }
  }

  return null;
}

export function isOfferExpired(offer: FlightOffer): boolean {
  if (!offer.expiresAt) return false;
  const expiryMs = new Date(offer.expiresAt).getTime();
  if (Number.isNaN(expiryMs)) return false;
  return Date.now() >= expiryMs;
}

function buildCacheKey(request: FlightSearchRequest): string {
  return JSON.stringify({
    origin: request.origin.trim().toUpperCase(),
    destination: request.destination.trim().toUpperCase(),
    departureDate: request.departureDate.trim(),
    returnDate: request.returnDate?.trim() || '',
    passengers: request.passengers,
    cabinClass: request.cabinClass || 'economy',
    maxConnections: request.maxConnections ?? null,
  });
}

function getCachedResponse(key: string): FlightSearchResponse | null {
  const entry = searchCache.get(key);
  if (!entry) return null;

  if (Date.now() - entry.storedAt > CACHE_TTL_MS) {
    searchCache.delete(key);
    return null;
  }

  // Filter out expired offers; if all offers expired, invalidate cache entry
  const validOffers = entry.response.offers.filter((offer) => !isOfferExpired(offer));
  if (entry.response.offers.length > 0 && validOffers.length === 0) {
    searchCache.delete(key);
    return null;
  }

  return {
    ...entry.response,
    offers: validOffers,
  };
}

/**
 * Formats ISO 8601 duration strings from Duffel (e.g. "PT14H35M" or "P1DT2H10M") into "14h 35m".
 */
export function formatDuffelDuration(duration: string | undefined | null): string {
  if (!duration || duration === 'Not provided') return 'Not provided';
  const match = duration.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?$/i);
  if (!match) return duration;

  const days = match[1] ? Number(match[1]) : 0;
  const hours = match[2] ? Number(match[2]) : 0;
  const mins = match[3] ? Number(match[3]) : 0;
  const totalHours = days * 24 + hours;

  const parts: string[] = [];
  if (totalHours > 0) parts.push(`${totalHours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  return parts.length > 0 ? parts.join(' ') : '0m';
}

/**
 * Formats ISO 8601 timestamps from Duffel into readable local time + short date (e.g. "08:30 AM").
 */
export function formatFlightTime(isoString: string | undefined | null): string {
  if (!isoString || isoString === 'Not provided') return 'Not provided';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatFlightDate(isoString: string | undefined | null): string {
  if (!isoString || isoString === 'Not provided') return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Formats a Duffel price + currency cleanly without inventing exchange rates.
 */
export function formatOfferPrice(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency || 'USD'} ${amount.toFixed(2)}`;
  }
}

/**
 * Converts a selected Duffel FlightOffer into outbound/return FlightOption summary entries
 * for compatibility with DreamTripResult.flights (no fake data invented).
 */
export function mapOfferToFlightOptions(offer: FlightOffer): {
  outbound: FlightOption[];
  return: FlightOption[];
} {
  const outbound: FlightOption[] = [];
  const returnFlights: FlightOption[] = [];

  for (const slice of offer.slices) {
    const firstSeg = slice.segments[0];
    const mapped: FlightOption = {
      id: `${offer.id}_${slice.id}`,
      airline: firstSeg?.operatingCarrierName || offer.airlineName || 'Not provided',
      flightNumber: firstSeg?.flightNumber || 'Not provided',
      departureTime: formatFlightTime(slice.departureTime),
      arrivalTime: formatFlightTime(slice.arrivalTime),
      duration: formatDuffelDuration(slice.duration),
      price: offer.totalAmount,
      logo: offer.airlineLogo || firstSeg?.marketingCarrierLogo || '',
      origin: slice.originCode,
      destination: slice.destinationCode,
    };

    if (slice.direction === 'outbound') {
      outbound.push(mapped);
    } else {
      returnFlights.push(mapped);
    }
  }

  return { outbound, return: returnFlights };
}

/**
 * Invokes the authenticated Supabase `flight-search` Edge Function.
 * Never exposes DUFFEL_ACCESS_TOKEN and never falls back to fake flight results.
 */
export async function searchFlights(
  request: FlightSearchRequest,
  options?: { skipCache?: boolean }
): Promise<FlightSearchResponse> {
  const origin = (request.origin || '').trim().toUpperCase();
  const destination = (request.destination || '').trim().toUpperCase();
  const cabinClass: FlightCabinClass = request.cabinClass || 'economy';

  if (!IATA_REGEX.test(origin)) {
    const err: FlightServiceError = {
      code: 'INVALID_INPUT',
      message: 'Please provide a valid 3-letter origin airport IATA code (e.g., BLR).',
      status: 400,
    };
    throw err;
  }

  if (!IATA_REGEX.test(destination)) {
    const err: FlightServiceError = {
      code: 'INVALID_INPUT',
      message: 'Please provide a valid 3-letter destination airport IATA code (e.g., JFK).',
      status: 400,
    };
    throw err;
  }

  if (origin === destination) {
    const err: FlightServiceError = {
      code: 'INVALID_INPUT',
      message: 'Origin and destination airport codes must be different.',
      status: 400,
    };
    throw err;
  }

  const normalizedRequest: FlightSearchRequest = {
    ...request,
    origin,
    destination,
    cabinClass,
  };

  const cacheKey = buildCacheKey(normalizedRequest);

  if (!options?.skipCache) {
    const cached = getCachedResponse(cacheKey);
    if (cached) return cached;
  }

  // Deduplicate simultaneous identical requests
  const existing = inFlightRequests.get(cacheKey);
  if (existing) return existing;

  const requestPromise = (async (): Promise<FlightSearchResponse> => {
    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData?.session;

    if (!session?.access_token) {
      const err: FlightServiceError = {
        code: 'UNAUTHORIZED',
        message: 'Please log in to search flights.',
        status: 401,
      };
      throw err;
    }

    const { data, error } = await supabase.functions.invoke('flight-search', {
      body: normalizedRequest,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });

    if (error) {
      let responseBody = '';
      if ((error as any).context) {
        try {
          const ctx = (error as any).context;
          const cloned = ctx.clone ? ctx.clone() : ctx;
          responseBody = await cloned.text();
        } catch {
          responseBody = '';
        }
      }

      let parsed: any = null;
      try {
        parsed = JSON.parse(responseBody);
      } catch {
        // Non-JSON response
      }

      const status = (error as any).status || (error as any).context?.status;
      if (parsed?.error?.message) {
        throw {
          code: parsed.error.code || 'FLIGHT_SEARCH_ERROR',
          message: parsed.error.message,
          status,
        } as FlightServiceError;
      }

      if (status === 404) {
        throw {
          code: 'FUNCTION_NOT_DEPLOYED',
          message: 'Flight search service (flight-search Edge Function) is not deployed yet on Supabase.',
          status: 404,
        } as FlightServiceError;
      }

      if (status === 401) {
        throw {
          code: 'UNAUTHORIZED',
          message: 'Your session has expired. Please log in again to search flights.',
          status: 401,
        } as FlightServiceError;
      }

      if (status === 429) {
        throw {
          code: 'RATE_LIMITED',
          message: 'Too many flight searches. Please wait a moment and try again.',
          status: 429,
        } as FlightServiceError;
      }

      throw {
        code: 'NETWORK_ERROR',
        message: error.message || 'Unable to reach the flight search service. Please try again.',
        status,
      } as FlightServiceError;
    }

    if (data?.error) {
      throw {
        code: data.error.code || 'FLIGHT_SEARCH_ERROR',
        message: data.error.message || 'Flight search failed. Please try again.',
      } as FlightServiceError;
    }

    if (!data || !Array.isArray(data.offers)) {
      throw {
        code: 'UNEXPECTED_RESPONSE',
        message: 'Received an unexpected response format from the flight search service.',
      } as FlightServiceError;
    }

    const response: FlightSearchResponse = data as FlightSearchResponse;
    searchCache.set(cacheKey, {
      response,
      storedAt: Date.now(),
    });

    return response;
  })();

  inFlightRequests.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

export function clearFlightSearchCache(): void {
  searchCache.clear();
}
