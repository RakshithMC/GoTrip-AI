import { supabase } from './supabaseClient';
import { HotelDestination, HotelDestinationSearchResponse } from '../types';

export interface HotelDestinationServiceError {
  code: string;
  message: string;
  status?: number;
}

export interface HotelCountryOption {
  code: string;
  name: string;
}

export interface HotelDestinationSyncState {
  syncKey: string;
  lastSuccessfulSyncAt: string | null;
  lastUpdateDate: string | null;
  recordsSynced: number;
  totalReported: number;
  status: 'idle' | 'running' | 'succeeded' | 'failed';
  lastError: string | null;
}

export interface HotelDestinationSyncResult {
  syncKey: string;
  status: string;
  recordsSynced: number;
  totalReported: number;
  pagesProcessed: number;
  incrementalApplied: boolean;
  hasMore: boolean;
  nextFrom: number | null;
  lastSuccessfulSyncAt: string;
}

/**
 * ISO 3166-1 alpha-2 country selector options (country labels only — never mock destinations).
 */
export const HOTEL_COUNTRY_OPTIONS: HotelCountryOption[] = [
  { code: 'IN', name: 'India' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'SG', name: 'Singapore' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'FR', name: 'France' },
  { code: 'TH', name: 'Thailand' },
  { code: 'US', name: 'United States' },
  { code: 'IT', name: 'Italy' },
  { code: 'ES', name: 'Spain' },
  { code: 'JP', name: 'Japan' },
  { code: 'DE', name: 'Germany' },
  { code: 'ID', name: 'Indonesia' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'AU', name: 'Australia' },
  { code: 'TR', name: 'Turkey' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'EG', name: 'Egypt' },
  { code: 'MV', name: 'Maldives' },
  { code: 'LK', name: 'Sri Lanka' },
  { code: 'CN', name: 'China' },
  { code: 'NG', name: 'Nigeria' },
  { code: 'CA', name: 'Canada' },
  { code: 'KR', name: 'South Korea' },
  { code: 'HK', name: 'Hong Kong' },
  { code: 'VN', name: 'Vietnam' },
  { code: 'PH', name: 'Philippines' },
  { code: 'QA', name: 'Qatar' },
  { code: 'PT', name: 'Portugal' },
  { code: 'GR', name: 'Greece' },
  { code: 'AT', name: 'Austria' },
  { code: 'IE', name: 'Ireland' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'KE', name: 'Kenya' },
];

const STATIC_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours frontend session cache
const STORAGE_PREFIX = 'gotrip_hb_dests_v2_';

interface CacheEntry {
  data: HotelDestinationSearchResponse;
  storedAt: number;
}

const memoryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<HotelDestinationSearchResponse>>();

function buildCacheKey(countryCode: string, query: string, from: number, to: number): string {
  return `${countryCode.toUpperCase()}:${query.trim().toLowerCase()}:${from}:${to}`;
}

function readCache(key: string): HotelDestinationSearchResponse | null {
  const mem = memoryCache.get(key);
  if (mem) {
    if (Date.now() - mem.storedAt <= STATIC_CACHE_TTL_MS) {
      return mem.data;
    }
    memoryCache.delete(key);
  }

  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
      if (raw) {
        const parsed: CacheEntry = JSON.parse(raw);
        if (Date.now() - parsed.storedAt <= STATIC_CACHE_TTL_MS) {
          memoryCache.set(key, parsed);
          return parsed.data;
        }
        window.sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return null;
}

function writeCache(key: string, data: HotelDestinationSearchResponse): void {
  const entry: CacheEntry = { data, storedAt: Date.now() };
  memoryCache.set(key, entry);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getCountryName(countryCode: string): string {
  const match = HOTEL_COUNTRY_OPTIONS.find((c) => c.code === countryCode.toUpperCase());
  return match ? match.name : countryCode.toUpperCase();
}

/**
 * Fetches synchronized Hotelbeds destinations from Supabase (public.hotelbeds_destinations).
 * Follows Hotelbeds Content API best practice: serves autocomplete locally from Supabase
 * instead of calling the live Hotelbeds Content API on every search.
 * Requires an authenticated Supabase session (enforced by RLS).
 * Never returns mock destinations on failure.
 */
export async function fetchHotelDestinations(params: {
  countryCode: string;
  query?: string;
  language?: string;
  from?: number;
  to?: number;
  skipCache?: boolean;
}): Promise<HotelDestinationSearchResponse> {
  const countryCode = (params.countryCode || '').trim().toUpperCase();
  const query = (params.query || '').trim();
  const from = params.from ?? 1;
  const to = params.to ?? 500;

  if (!/^[A-Z]{2}$/.test(countryCode)) {
    throw {
      code: 'INVALID_INPUT',
      message: 'Please select a valid 2-letter country code.',
      status: 400,
    } as HotelDestinationServiceError;
  }

  const cacheKey = buildCacheKey(countryCode, query, from, to);

  if (!params.skipCache) {
    const cached = readCache(cacheKey);
    if (cached) return cached;
  }

  const existing = inFlightRequests.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<HotelDestinationSearchResponse> => {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session?.access_token) {
      throw {
        code: 'UNAUTHORIZED',
        message: 'Please log in to search hotel destinations.',
        status: 401,
      } as HotelDestinationServiceError;
    }

    let dbQuery = supabase
      .from('hotelbeds_destinations')
      .select('code, name, country_code', { count: 'exact' })
      .eq('country_code', countryCode)
      .order('name', { ascending: true })
      .range(from - 1, to - 1);

    if (query) {
      const escaped = query.replace(/[%_,]/g, '');
      if (escaped) {
        dbQuery = dbQuery.or(`name.ilike.%${escaped}%,code.ilike.%${escaped}%`);
      }
    }

    const { data, count, error } = await dbQuery;

    if (error) {
      throw {
        code: 'DATABASE_ERROR',
        message: error.message || 'Unable to load hotel destinations from Supabase.',
      } as HotelDestinationServiceError;
    }

    const destinations: HotelDestination[] = (data || []).map((row: any) => ({
      code: String(row.code),
      name: String(row.name),
      countryCode: String(row.country_code),
    }));

    const normalized: HotelDestinationSearchResponse = {
      destinations,
      total: typeof count === 'number' ? count : destinations.length,
      from,
      to,
    };

    writeCache(cacheKey, normalized);
    return normalized;
  })();

  inFlightRequests.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

/**
 * Reads the last synchronization status for a country or global destination dataset.
 */
export async function getDestinationSyncStatus(
  countryCode?: string,
  language: string = 'ENG'
): Promise<HotelDestinationSyncState | null> {
  const syncKey = countryCode
    ? `destinations:${countryCode.toUpperCase()}:${language.toUpperCase()}`
    : `destinations:ALL:${language.toUpperCase()}`;

  const { data, error } = await supabase
    .from('hotelbeds_sync_state')
    .select('*')
    .eq('sync_key', syncKey)
    .maybeSingle();

  if (error || !data) return null;

  return {
    syncKey: String(data.sync_key),
    lastSuccessfulSyncAt: data.last_successful_sync_at || null,
    lastUpdateDate: data.last_update_date || null,
    recordsSynced: Number(data.records_synced || 0),
    totalReported: Number(data.total_reported || 0),
    status: data.status || 'idle',
    lastError: data.last_error || null,
  };
}

/**
 * Triggers the controlled server-side synchronization Edge Function (`hotelbeds-sync-destinations`).
 * Intended for explicit periodic/admin refreshes — never called automatically on every search.
 */
export async function triggerDestinationSync(options?: {
  countryCode?: string;
  language?: string;
  pageSize?: number;
  startFrom?: number;
  incremental?: boolean;
}): Promise<HotelDestinationSyncResult> {
  const { data, error } = await supabase.functions.invoke('hotelbeds-sync-destinations', {
    body: options || {},
  });

  if (error) {
    let message = error.message || 'Destination sync failed.';
    const ctx = (error as any).context;
    if (ctx && typeof ctx.clone === 'function') {
      try {
        const parsed = await ctx.clone().json();
        if (parsed?.error?.message) message = String(parsed.error.message);
      } catch {
        // Keep generic message
      }
    }
    throw { code: 'SYNC_FAILED', message } as HotelDestinationServiceError;
  }

  if (data?.error) {
    throw {
      code: String(data.error.code || 'SYNC_FAILED'),
      message: String(data.error.message || 'Destination sync failed.'),
    } as HotelDestinationServiceError;
  }

  clearHotelDestinationCache();
  return data as HotelDestinationSyncResult;
}

export function filterDestinations(
  destinations: HotelDestination[],
  query: string
): HotelDestination[] {
  const q = query.trim().toLowerCase();
  if (!q) return destinations;
  return destinations.filter(
    (d) => d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q)
  );
}

export function clearHotelDestinationCache(): void {
  memoryCache.clear();
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => window.sessionStorage.removeItem(k));
    }
  } catch {
    // Ignore storage errors
  }
}
