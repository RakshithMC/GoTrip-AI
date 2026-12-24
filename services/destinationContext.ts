import { DestinationContext, PlannedLocation } from '../types';
import { resolveAirportCode, resolveNearestAirportByCoords } from './flightService';

interface CountryEntry {
  countryName: string;
  countryCode: string;
}

const COUNTRY_LOOKUP: Record<string, CountryEntry> = {
  india: { countryName: 'India', countryCode: 'IN' },
  in: { countryName: 'India', countryCode: 'IN' },
  'united arab emirates': { countryName: 'United Arab Emirates', countryCode: 'AE' },
  uae: { countryName: 'United Arab Emirates', countryCode: 'AE' },
  ae: { countryName: 'United Arab Emirates', countryCode: 'AE' },
  'united states': { countryName: 'United States', countryCode: 'US' },
  'united states of america': { countryName: 'United States', countryCode: 'US' },
  usa: { countryName: 'United States', countryCode: 'US' },
  us: { countryName: 'United States', countryCode: 'US' },
  'united kingdom': { countryName: 'United Kingdom', countryCode: 'GB' },
  uk: { countryName: 'United Kingdom', countryCode: 'GB' },
  gb: { countryName: 'United Kingdom', countryCode: 'GB' },
  france: { countryName: 'France', countryCode: 'FR' },
  fr: { countryName: 'France', countryCode: 'FR' },
  italy: { countryName: 'Italy', countryCode: 'IT' },
  it: { countryName: 'Italy', countryCode: 'IT' },
  spain: { countryName: 'Spain', countryCode: 'ES' },
  es: { countryName: 'Spain', countryCode: 'ES' },
  germany: { countryName: 'Germany', countryCode: 'DE' },
  de: { countryName: 'Germany', countryCode: 'DE' },
  japan: { countryName: 'Japan', countryCode: 'JP' },
  jp: { countryName: 'Japan', countryCode: 'JP' },
  thailand: { countryName: 'Thailand', countryCode: 'TH' },
  th: { countryName: 'Thailand', countryCode: 'TH' },
  indonesia: { countryName: 'Indonesia', countryCode: 'ID' },
  id: { countryName: 'Indonesia', countryCode: 'ID' },
  malaysia: { countryName: 'Malaysia', countryCode: 'MY' },
  my: { countryName: 'Malaysia', countryCode: 'MY' },
  australia: { countryName: 'Australia', countryCode: 'AU' },
  au: { countryName: 'Australia', countryCode: 'AU' },
  switzerland: { countryName: 'Switzerland', countryCode: 'CH' },
  ch: { countryName: 'Switzerland', countryCode: 'CH' },
  netherlands: { countryName: 'Netherlands', countryCode: 'NL' },
  nl: { countryName: 'Netherlands', countryCode: 'NL' },
  egypt: { countryName: 'Egypt', countryCode: 'EG' },
  eg: { countryName: 'Egypt', countryCode: 'EG' },
  turkey: { countryName: 'Turkey', countryCode: 'TR' },
  tr: { countryName: 'Turkey', countryCode: 'TR' },
  'sri lanka': { countryName: 'Sri Lanka', countryCode: 'LK' },
  lk: { countryName: 'Sri Lanka', countryCode: 'LK' },
  maldives: { countryName: 'Maldives', countryCode: 'MV' },
  mv: { countryName: 'Maldives', countryCode: 'MV' },
  canada: { countryName: 'Canada', countryCode: 'CA' },
  ca: { countryName: 'Canada', countryCode: 'CA' },
  china: { countryName: 'China', countryCode: 'CN' },
  cn: { countryName: 'China', countryCode: 'CN' },
  'south korea': { countryName: 'South Korea', countryCode: 'KR' },
  kr: { countryName: 'South Korea', countryCode: 'KR' },
  'south africa': { countryName: 'South Africa', countryCode: 'ZA' },
  za: { countryName: 'South Africa', countryCode: 'ZA' },
  brazil: { countryName: 'Brazil', countryCode: 'BR' },
  br: { countryName: 'Brazil', countryCode: 'BR' },
  mexico: { countryName: 'Mexico', countryCode: 'MX' },
  mx: { countryName: 'Mexico', countryCode: 'MX' },
  nigeria: { countryName: 'Nigeria', countryCode: 'NG' },
  ng: { countryName: 'Nigeria', countryCode: 'NG' },
  kenya: { countryName: 'Kenya', countryCode: 'KE' },
  ke: { countryName: 'Kenya', countryCode: 'KE' },
  ghana: { countryName: 'Ghana', countryCode: 'GH' },
  gh: { countryName: 'Ghana', countryCode: 'GH' },
  'new zealand': { countryName: 'New Zealand', countryCode: 'NZ' },
  nz: { countryName: 'New Zealand', countryCode: 'NZ' },
  vietnam: { countryName: 'Vietnam', countryCode: 'VN' },
  vn: { countryName: 'Vietnam', countryCode: 'VN' },
  philippines: { countryName: 'Philippines', countryCode: 'PH' },
  ph: { countryName: 'Philippines', countryCode: 'PH' },
  nepal: { countryName: 'Nepal', countryCode: 'NP' },
  np: { countryName: 'Nepal', countryCode: 'NP' },
  'saudi arabia': { countryName: 'Saudi Arabia', countryCode: 'SA' },
  sa: { countryName: 'Saudi Arabia', countryCode: 'SA' },
  qatar: { countryName: 'Qatar', countryCode: 'QA' },
  qa: { countryName: 'Qatar', countryCode: 'QA' },
  oman: { countryName: 'Oman', countryCode: 'OM' },
  om: { countryName: 'Oman', countryCode: 'OM' },
  portugal: { countryName: 'Portugal', countryCode: 'PT' },
  pt: { countryName: 'Portugal', countryCode: 'PT' },
  greece: { countryName: 'Greece', countryCode: 'GR' },
  gr: { countryName: 'Greece', countryCode: 'GR' },
  austria: { countryName: 'Austria', countryCode: 'AT' },
  at: { countryName: 'Austria', countryCode: 'AT' },
  ireland: { countryName: 'Ireland', countryCode: 'IE' },
  ie: { countryName: 'Ireland', countryCode: 'IE' },
  singapore: { countryName: 'Singapore', countryCode: 'SG' },
  sg: { countryName: 'Singapore', countryCode: 'SG' },
};

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Builds ONE authoritative DestinationContext from the AI Planner's selected location.
 * - Detects country-only destinations (e.g., "United States", "India") so neither Duffel
 *   nor Hotelbeds ever guesses an arbitrary airport (e.g. JFK) or hotel destination.
 * - Preserves any explicit city/country/airport/hotel codes already on the location object.
 */
export function buildDestinationContext(
  location?: PlannedLocation | null,
  fallbackName?: string
): DestinationContext | null {
  const displayName = (location?.name || fallbackName || '').trim();
  if (!displayName) return null;

  const parts = displayName
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const normalizedFirst = normalize(parts[0] || '');
  const firstAsCountry = COUNTRY_LOOKUP[normalizedFirst];

  // Check if the entire destination string refers only to a country (no city provided)
  const isCountryOnly =
    parts.length === 1 &&
    Boolean(firstAsCountry) &&
    !location?.cityName &&
    !location?.airportCode &&
    !location?.hotelDestinationCode;

  if (isCountryOnly && firstAsCountry) {
    return {
      displayName,
      cityName: undefined,
      countryName: location?.countryName || firstAsCountry.countryName,
      countryCode: location?.countryCode || firstAsCountry.countryCode,
      airportCode: undefined,
      hotelDestinationCode: undefined,
      placeId: location?.placeId,
      isCountryOnly: true,
    };
  }

  // Extract country from trailing segments if present
  let countryName = location?.countryName;
  let countryCode = location?.countryCode;
  if (!countryName || !countryCode) {
    for (let i = parts.length - 1; i >= 1; i--) {
      const entry = COUNTRY_LOOKUP[normalize(parts[i])];
      if (entry) {
        countryName = countryName || entry.countryName;
        countryCode = countryCode || entry.countryCode;
        break;
      }
    }
  }

  const cityName = location?.cityName || parts[0] || undefined;

  // Resolve airport code ONLY for city/airport destinations (never for country-only)
  // Falls back to nearest major commercial airport by real coordinates so customers never need to know IATA codes
  const airportCode =
    location?.airportCode?.trim().toUpperCase() ||
    resolveAirportCode(displayName) ||
    (cityName ? resolveAirportCode(cityName) : null) ||
    resolveNearestAirportByCoords(location?.lat, location?.lng) ||
    undefined;

  return {
    displayName,
    cityName,
    countryName,
    countryCode,
    airportCode,
    hotelDestinationCode: location?.hotelDestinationCode?.trim().toUpperCase() || undefined,
    placeId: location?.placeId,
    isCountryOnly: false,
  };
}
