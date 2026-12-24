/**
 * GoTrip AI — Live Currency Conversion Service
 *
 * Fetches real-time foreign exchange rates from ExchangeRate-API Open Access
 * (`https://open.er-api.com/v6/latest/{baseCurrency}`) — no API key required,
 * supports all currencies in the GoTrip AI profile selector (including AED, INR, USD, EUR, GBP, etc.).
 *
 * RULES:
 * - Zero hardcoded exchange rates.
 * - Preserves original provider amount & currency untouched.
 * - Caches fetched rates in memory + localStorage for 6 hours with retrieval timestamp.
 * - Deduplicates concurrent fetches per base currency.
 * - If source === target, skips network call and returns exact original amount.
 * - If exchange-rate service is unavailable, falls back to displaying the original provider currency
 *   (NEVER displays a fabricated or incorrectly converted amount).
 */

export interface ExchangeRateTable {
  baseCurrency: string;
  rates: Record<string, number>;
  fetchedAt: string; // ISO timestamp when fetched by client
  providerUpdatedAt: string | null; // Provider's reported update timestamp
  source: 'open.er-api.com';
}

export interface ConvertedAmountResult {
  /** Exact amount to display (converted if rate available, else original) */
  displayAmount: number;
  /** Currency code matching displayAmount */
  displayCurrency: string;
  /** Original provider amount (never mutated) */
  originalAmount: number;
  /** Original provider currency code */
  originalCurrency: string;
  /** True only when actually converted to a DIFFERENT currency using a live rate */
  isConverted: boolean;
  /** True when source and target currencies are identical */
  sameCurrency: boolean;
  /** True when conversion was requested but live rate was unavailable */
  rateUnavailable: boolean;
  /** Applied exchange rate when converted */
  rate: number | null;
  /** ISO timestamp of when the rate table was fetched */
  rateFetchedAt: string | null;
}

const FX_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const FX_STORAGE_PREFIX = 'gotrip_fx_rates_v1_';
const FX_ENDPOINT_BASE = 'https://open.er-api.com/v6/latest';

const memoryCache = new Map<string, ExchangeRateTable>();
const inFlightFetches = new Map<string, Promise<ExchangeRateTable | null>>();

function readCachedRates(base: string): ExchangeRateTable | null {
  const mem = memoryCache.get(base);
  if (mem && Date.now() - new Date(mem.fetchedAt).getTime() <= FX_CACHE_TTL_MS) {
    return mem;
  }
  if (mem) {
    memoryCache.delete(base);
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(`${FX_STORAGE_PREFIX}${base}`);
      if (raw) {
        const parsed: ExchangeRateTable = JSON.parse(raw);
        if (
          parsed &&
          parsed.baseCurrency === base &&
          parsed.rates &&
          typeof parsed.rates === 'object' &&
          Date.now() - new Date(parsed.fetchedAt).getTime() <= FX_CACHE_TTL_MS
        ) {
          memoryCache.set(base, parsed);
          return parsed;
        }
        window.localStorage.removeItem(`${FX_STORAGE_PREFIX}${base}`);
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return null;
}

function writeCachedRates(table: ExchangeRateTable): void {
  memoryCache.set(table.baseCurrency, table);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        `${FX_STORAGE_PREFIX}${table.baseCurrency}`,
        JSON.stringify(table)
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Fetches live exchange rates for `baseCurrency` (with 6-hour cache + deduplication).
 * Returns `null` if the live service fails — never returns hardcoded rates.
 */
export async function getExchangeRates(baseCurrency: string): Promise<ExchangeRateTable | null> {
  const base = (baseCurrency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(base)) return null;

  const cached = readCachedRates(base);
  if (cached) return cached;

  const existing = inFlightFetches.get(base);
  if (existing) return existing;

  const promise = (async (): Promise<ExchangeRateTable | null> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${FX_ENDPOINT_BASE}/${encodeURIComponent(base)}`, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (!res.ok) {
        return null;
      }

      const json = await res.json();
      if (json?.result !== 'success' || !json?.rates || typeof json.rates !== 'object') {
        return null;
      }

      const table: ExchangeRateTable = {
        baseCurrency: base,
        rates: json.rates as Record<string, number>,
        fetchedAt: new Date().toISOString(),
        providerUpdatedAt:
          typeof json.time_last_update_utc === 'string' ? json.time_last_update_utc : null,
        source: 'open.er-api.com',
      };

      writeCachedRates(table);
      return table;
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  })();

  inFlightFetches.set(base, promise);
  try {
    return await promise;
  } finally {
    inFlightFetches.delete(base);
  }
}

/**
 * Converts a provider amount from `sourceCurrency` to `targetCurrency` using a fetched rate table.
 * Always preserves original amount & currency; never fabricates rates.
 */
export function convertProviderAmount(
  amount: number,
  sourceCurrency: string,
  targetCurrency: string,
  rateTable: ExchangeRateTable | null
): ConvertedAmountResult {
  const originalCurrency = (sourceCurrency || 'EUR').trim().toUpperCase();
  const target = (targetCurrency || originalCurrency).trim().toUpperCase();

  if (originalCurrency === target) {
    return {
      displayAmount: amount,
      displayCurrency: originalCurrency,
      originalAmount: amount,
      originalCurrency,
      isConverted: false,
      sameCurrency: true,
      rateUnavailable: false,
      rate: 1,
      rateFetchedAt: null,
    };
  }

  const rate =
    rateTable &&
    rateTable.baseCurrency === originalCurrency &&
    typeof rateTable.rates[target] === 'number' &&
    Number.isFinite(rateTable.rates[target]) &&
    rateTable.rates[target] > 0
      ? rateTable.rates[target]
      : null;

  if (rate === null) {
    return {
      displayAmount: amount,
      displayCurrency: originalCurrency,
      originalAmount: amount,
      originalCurrency,
      isConverted: false,
      sameCurrency: false,
      rateUnavailable: true,
      rate: null,
      rateFetchedAt: null,
    };
  }

  return {
    displayAmount: amount * rate,
    displayCurrency: target,
    originalAmount: amount,
    originalCurrency,
    isConverted: true,
    sameCurrency: false,
    rateUnavailable: false,
    rate,
    rateFetchedAt: rateTable!.fetchedAt,
  };
}

/**
 * Formats an exact monetary amount in the given ISO currency code using Intl.NumberFormat.
 * Does NOT apply any hidden conversion multiplier.
 */
export function formatExactCurrency(amount: number, currencyCode: string): string {
  const code = (currencyCode || 'EUR').trim().toUpperCase();
  try {
    const isZeroDecimal = code === 'JPY' || code === 'INR';
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: isZeroDecimal ? 0 : 2,
      maximumFractionDigits: isZeroDecimal ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

export function clearExchangeRateCache(): void {
  memoryCache.clear();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(FX_STORAGE_PREFIX)) toRemove.push(k);
      }
      toRemove.forEach((k) => window.localStorage.removeItem(k));
    }
  } catch {
    // Ignore storage errors
  }
}
