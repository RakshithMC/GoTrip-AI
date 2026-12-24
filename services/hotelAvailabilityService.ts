import { supabase } from './supabaseClient';
import {
  HotelCheckRateResponse,
  HotelSearchRequest,
  HotelSearchResponse,
} from '../types';

export interface HotelAvailabilityServiceError {
  code: string;
  message: string;
  status?: number;
}

const COUNTRY_NAME_TO_ISO: Record<string, string> = {
  india: 'IN',
  in: 'IN',
  'united arab emirates': 'AE',
  uae: 'AE',
  ae: 'AE',
  singapore: 'SG',
  sg: 'SG',
  'united kingdom': 'GB',
  uk: 'GB',
  gb: 'GB',
  france: 'FR',
  fr: 'FR',
  thailand: 'TH',
  th: 'TH',
  'united states': 'US',
  usa: 'US',
  us: 'US',
  italy: 'IT',
  it: 'IT',
  spain: 'ES',
  es: 'ES',
  japan: 'JP',
  jp: 'JP',
  germany: 'DE',
  de: 'DE',
  indonesia: 'ID',
  id: 'ID',
  malaysia: 'MY',
  my: 'MY',
  australia: 'AU',
  au: 'AU',
  turkey: 'TR',
  tr: 'TR',
  switzerland: 'CH',
  ch: 'CH',
  netherlands: 'NL',
  nl: 'NL',
  egypt: 'EG',
  eg: 'EG',
  maldives: 'MV',
  mv: 'MV',
  'sri lanka': 'LK',
  lk: 'LK',
};

/**
 * Common spelling/rename variations used strictly as search candidates when querying
 * `public.hotelbeds_destinations`. Never returns hardcoded destination codes.
 */
const CITY_NAME_ALIASES: Record<string, string[]> = {
  bengaluru: ['Bangalore', 'Bengaluru'],
  bangalore: ['Bangalore', 'Bengaluru'],
  mumbai: ['Mumbai', 'Bombay'],
  bombay: ['Mumbai', 'Bombay'],
  chennai: ['Chennai', 'Madras'],
  madras: ['Chennai', 'Madras'],
  kolkata: ['Kolkata', 'Calcutta'],
  calcutta: ['Kolkata', 'Calcutta'],
  kochi: ['Kochi', 'Cochin'],
  cochin: ['Kochi', 'Cochin'],
  mysuru: ['Mysore', 'Mysuru'],
  mysore: ['Mysore', 'Mysuru'],
  gurugram: ['Gurgaon', 'Gurugram'],
  gurgaon: ['Gurgaon', 'Gurugram'],
  thiruvananthapuram: ['Trivandrum', 'Thiruvananthapuram'],
  trivandrum: ['Trivandrum', 'Thiruvananthapuram'],
  varanasi: ['Varanasi', 'Benares'],
  'new delhi': ['New Delhi', 'Delhi'],
  delhi: ['Delhi', 'New Delhi'],
  pune: ['Pune', 'Poona'],
  mangaluru: ['Mangalore', 'Mangaluru'],
  mangalore: ['Mangalore', 'Mangaluru'],
  panaji: ['Panaji', 'Panjim', 'Goa'],
};

function normalizeLookupText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCountryCode(parts: string[]): string | null {
  for (let i = parts.length - 1; i >= 1; i--) {
    const candidate = normalizeLookupText(parts[i]).toLowerCase();
    if (COUNTRY_NAME_TO_ISO[candidate]) {
      return COUNTRY_NAME_TO_ISO[candidate];
    }
  }
  return null;
}

/**
 * Resolves a trip destination name (e.g. "Bengaluru, India" or "Dubai, UAE") to an official
 * Hotelbeds destination code using the locally synchronized `public.hotelbeds_destinations` table.
 * Handles normalized name variations (e.g. Bengaluru <-> Bangalore) and country scoping.
 * Returns null if missing or ambiguous (never fabricates a code or picks an arbitrary match).
 */
export async function resolveHotelbedsDestinationCode(
  destinationName: string | undefined | null
): Promise<{ code: string; name: string; countryCode: string } | null> {
  if (!destinationName) return null;

  const parts = destinationName
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) return null;

  const rawCity = normalizeLookupText(parts[0]);
  if (!rawCity) return null;

  const countryCode = extractCountryCode(parts);
  const aliasList = CITY_NAME_ALIASES[rawCity.toLowerCase()];
  const candidateNames = aliasList
    ? Array.from(new Set([rawCity, ...aliasList]))
    : [rawCity];

  try {
    // 1. Exact case-insensitive match for each candidate name (scoped by countryCode if known)
    for (const candidate of candidateNames) {
      const escaped = candidate.replace(/[%_,]/g, '');
      if (!escaped) continue;

      let q = supabase
        .from('hotelbeds_destinations')
        .select('code, name, country_code')
        .ilike('name', escaped);

      if (countryCode) {
        q = q.eq('country_code', countryCode);
      }

      const { data: exactRows } = await q.limit(2);
      if (Array.isArray(exactRows) && exactRows.length === 1 && exactRows[0]?.code) {
        return {
          code: String(exactRows[0].code),
          name: String(exactRows[0].name),
          countryCode: String(exactRows[0].country_code),
        };
      }
      // If multiple rows match exact name with no countryCode, refuse to guess ambiguously
      if (Array.isArray(exactRows) && exactRows.length > 1) {
        return null;
      }
    }

    // 2. Safe unique substring match (only succeeds when EXACTLY ONE destination matches)
    for (const candidate of candidateNames) {
      const escaped = candidate.replace(/[%_,]/g, '');
      if (!escaped) continue;

      let q = supabase
        .from('hotelbeds_destinations')
        .select('code, name, country_code')
        .ilike('name', `%${escaped}%`);

      if (countryCode) {
        q = q.eq('country_code', countryCode);
      }

      const { data: partialRows } = await q.limit(2);
      if (Array.isArray(partialRows) && partialRows.length === 1 && partialRows[0]?.code) {
        return {
          code: String(partialRows[0].code),
          name: String(partialRows[0].name),
          countryCode: String(partialRows[0].country_code),
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

function parseEdgeError(error: any, fallbackMessage: string): Promise<HotelAvailabilityServiceError> {
  return (async () => {
    let message = error?.message || fallbackMessage;
    let code = 'HOTEL_SEARCH_ERROR';
    const status = error?.status || error?.context?.status;

    const ctx = error?.context;
    if (ctx && typeof ctx.clone === 'function') {
      try {
        const parsed = await ctx.clone().json();
        if (parsed?.error?.message) {
          message = String(parsed.error.message);
          code = String(parsed.error.code || code);
        }
      } catch {
        // Keep generic message
      }
    }

    if (status === 401) {
      code = 'UNAUTHORIZED';
      message = 'Please log in to search live hotel availability.';
    } else if (status === 404 && !ctx) {
      code = 'FUNCTION_NOT_DEPLOYED';
      message = 'Hotel search service (hotelbeds-hotel-search) is not deployed yet on Supabase.';
    } else if (status === 429) {
      code = 'RATE_LIMITED';
      message = 'Too many hotel searches. Please wait a moment and try again.';
    }

    return { code, message, status };
  })();
}

/**
 * Searches real Hotelbeds hotel availability via the authenticated `hotelbeds-hotel-search` Edge Function.
 * Never returns mock/hardcoded hotels on failure.
 */
export async function searchHotelAvailability(
  request: HotelSearchRequest
): Promise<HotelSearchResponse> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData?.session?.access_token) {
    throw {
      code: 'UNAUTHORIZED',
      message: 'Please log in to search live hotel availability.',
      status: 401,
    } as HotelAvailabilityServiceError;
  }

  const { data, error } = await supabase.functions.invoke('hotelbeds-hotel-search', {
    body: {
      action: 'search',
      ...request,
    },
  });

  if (error) {
    throw await parseEdgeError(error, 'Unable to search hotel availability.');
  }

  if (data?.error) {
    throw {
      code: String(data.error.code || 'HOTEL_SEARCH_ERROR'),
      message: String(data.error.message || 'Hotel search failed.'),
    } as HotelAvailabilityServiceError;
  }

  if (!data || !Array.isArray(data.hotels)) {
    throw {
      code: 'INVALID_RESPONSE',
      message: 'Received an unexpected hotel search response format.',
    } as HotelAvailabilityServiceError;
  }

  return data as HotelSearchResponse;
}

/**
 * Verifies a specific rate via Hotelbeds CheckRate (`POST /hotel-api/1.0/checkrates`)
 * before presenting the rate, price, and cancellation policies as confirmed.
 */
export async function verifyHotelRate(rateKey: string): Promise<HotelCheckRateResponse> {
  const trimmed = (rateKey || '').trim();
  if (!trimmed) {
    throw {
      code: 'INVALID_INPUT',
      message: 'A valid rateKey is required to verify this rate.',
      status: 400,
    } as HotelAvailabilityServiceError;
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData?.session?.access_token) {
    throw {
      code: 'UNAUTHORIZED',
      message: 'Please log in to verify hotel rates.',
      status: 401,
    } as HotelAvailabilityServiceError;
  }

  const { data, error } = await supabase.functions.invoke('hotelbeds-hotel-search', {
    body: {
      action: 'checkRate',
      rateKey: trimmed,
    },
  });

  if (error) {
    throw await parseEdgeError(error, 'Unable to verify hotel rate.');
  }

  if (data?.error) {
    throw {
      code: String(data.error.code || 'CHECKRATE_FAILED'),
      message: String(data.error.message || 'Rate verification failed.'),
    } as HotelAvailabilityServiceError;
  }

  return data as HotelCheckRateResponse;
}

export function formatHotelPrice(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'EUR',
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency || 'EUR'} ${amount.toFixed(2)}`;
  }
}

export function formatCancellationDate(iso: string): string {
  if (!iso) return 'Unknown date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
