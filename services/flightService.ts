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
  cancun: 'CUN',
  guadalajara: 'GDL',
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
 * Real-world coordinates of major commercial airports used as a nearest-airport
 * fallback when a user selects a smaller city, town, suburb, or region whose
 * exact name is not in CITY_TO_IATA. Never fabricates IATA codes.
 */
const MAJOR_AIRPORTS_COORDS: Array<{ code: string; lat: number; lng: number }> = [
  // India
  { code: 'BLR', lat: 13.1986, lng: 77.7066 },
  { code: 'BOM', lat: 19.0896, lng: 72.8656 },
  { code: 'DEL', lat: 28.5562, lng: 77.1000 },
  { code: 'HYD', lat: 17.2403, lng: 78.4294 },
  { code: 'MAA', lat: 12.9941, lng: 80.1709 },
  { code: 'CCU', lat: 22.6547, lng: 88.4467 },
  { code: 'COK', lat: 10.1520, lng: 76.4019 },
  { code: 'GOI', lat: 15.3808, lng: 73.8314 },
  { code: 'PNQ', lat: 18.5821, lng: 73.9197 },
  { code: 'AMD', lat: 23.0772, lng: 72.6347 },
  { code: 'JAI', lat: 26.8242, lng: 75.8122 },
  { code: 'MYQ', lat: 12.2300, lng: 76.6556 },
  { code: 'IXE', lat: 12.9613, lng: 74.8901 },
  { code: 'CJB', lat: 11.0300, lng: 77.0434 },
  { code: 'IXM', lat: 9.8345, lng: 78.0934 },
  { code: 'TRV', lat: 8.4821, lng: 76.9201 },
  { code: 'CCJ', lat: 11.1368, lng: 75.9553 },
  { code: 'CNN', lat: 11.9186, lng: 75.5472 },
  { code: 'TRZ', lat: 10.7654, lng: 78.7097 },
  { code: 'LKO', lat: 26.7606, lng: 80.8893 },
  { code: 'VNS', lat: 25.4524, lng: 82.8593 },
  { code: 'ATQ', lat: 31.7096, lng: 74.7973 },
  { code: 'IXC', lat: 30.6735, lng: 76.7885 },
  { code: 'SXR', lat: 33.9871, lng: 74.7743 },
  { code: 'IXL', lat: 34.1359, lng: 77.5465 },
  { code: 'DED', lat: 30.1897, lng: 78.1803 },
  { code: 'IDR', lat: 22.7218, lng: 75.8011 },
  { code: 'BHO', lat: 23.2875, lng: 77.3374 },
  { code: 'NAG', lat: 21.0922, lng: 79.0472 },
  { code: 'STV', lat: 21.1141, lng: 72.7418 },
  { code: 'BDQ', lat: 22.3362, lng: 73.2263 },
  { code: 'UDR', lat: 24.6177, lng: 73.8961 },
  { code: 'JDH', lat: 26.2511, lng: 73.0489 },
  { code: 'PAT', lat: 25.5913, lng: 85.0880 },
  { code: 'IXR', lat: 23.3143, lng: 85.3217 },
  { code: 'BBI', lat: 20.2444, lng: 85.8178 },
  { code: 'GAU', lat: 26.1061, lng: 91.5859 },
  { code: 'VTZ', lat: 17.7212, lng: 83.2245 },
  { code: 'VGA', lat: 16.5304, lng: 80.7968 },
  { code: 'TIR', lat: 13.6325, lng: 79.5433 },
  { code: 'HBX', lat: 15.3617, lng: 75.0849 },
  { code: 'IXG', lat: 15.8593, lng: 74.6183 },
  { code: 'IXB', lat: 26.6812, lng: 88.3286 },
  { code: 'IXZ', lat: 11.6412, lng: 92.7297 },
  // UAE & Middle East
  { code: 'DXB', lat: 25.2532, lng: 55.3657 },
  { code: 'AUH', lat: 24.4330, lng: 54.6511 },
  { code: 'SHJ', lat: 25.3286, lng: 55.5172 },
  { code: 'DOH', lat: 25.2731, lng: 51.6081 },
  { code: 'MCT', lat: 23.5933, lng: 58.2844 },
  { code: 'RUH', lat: 24.9576, lng: 46.6988 },
  { code: 'JED', lat: 21.6796, lng: 39.1565 },
  // UK & Europe
  { code: 'LHR', lat: 51.4700, lng: -0.4543 },
  { code: 'MAN', lat: 53.3537, lng: -2.2750 },
  { code: 'EDI', lat: 55.9508, lng: -3.3615 },
  { code: 'DUB', lat: 53.4213, lng: -6.2701 },
  { code: 'CDG', lat: 49.0097, lng: 2.5479 },
  { code: 'AMS', lat: 52.3105, lng: 4.7683 },
  { code: 'FRA', lat: 50.0379, lng: 8.5622 },
  { code: 'MUC', lat: 48.3537, lng: 11.7750 },
  { code: 'BER', lat: 52.3667, lng: 13.5033 },
  { code: 'ZRH', lat: 47.4647, lng: 8.5492 },
  { code: 'GVA', lat: 46.2381, lng: 6.1089 },
  { code: 'VIE', lat: 48.1103, lng: 16.5697 },
  { code: 'FCO', lat: 41.8003, lng: 12.2389 },
  { code: 'MXP', lat: 45.6301, lng: 8.7255 },
  { code: 'VCE', lat: 45.5053, lng: 12.3519 },
  { code: 'MAD', lat: 40.4983, lng: -3.5676 },
  { code: 'BCN', lat: 41.2974, lng: 2.0833 },
  { code: 'LIS', lat: 38.7742, lng: -9.1342 },
  { code: 'PRG', lat: 50.1008, lng: 14.2600 },
  { code: 'ATH', lat: 37.9364, lng: 23.9445 },
  { code: 'IST', lat: 41.2753, lng: 28.7519 },
  { code: 'CPH', lat: 55.6180, lng: 12.6508 },
  { code: 'ARN', lat: 59.6519, lng: 17.9186 },
  { code: 'OSL', lat: 60.1939, lng: 11.1004 },
  { code: 'HEL', lat: 60.3172, lng: 24.9633 },
  // Asia-Pacific
  { code: 'SIN', lat: 1.3644, lng: 103.9915 },
  { code: 'KUL', lat: 2.7456, lng: 101.7099 },
  { code: 'BKK', lat: 13.6900, lng: 100.7501 },
  { code: 'HKT', lat: 8.1132, lng: 98.3169 },
  { code: 'DPS', lat: -8.7482, lng: 115.1672 },
  { code: 'CGK', lat: -6.1256, lng: 106.6559 },
  { code: 'HND', lat: 35.5494, lng: 139.7798 },
  { code: 'KIX', lat: 34.4347, lng: 135.2440 },
  { code: 'ICN', lat: 37.4602, lng: 126.4407 },
  { code: 'HKG', lat: 22.3080, lng: 113.9185 },
  { code: 'PEK', lat: 40.0799, lng: 116.6031 },
  { code: 'PVG', lat: 31.1443, lng: 121.8083 },
  { code: 'CMB', lat: 7.1808, lng: 79.8841 },
  { code: 'MLE', lat: 4.1918, lng: 73.5291 },
  { code: 'KTM', lat: 27.6966, lng: 85.3591 },
  { code: 'SYD', lat: -33.9399, lng: 151.1753 },
  { code: 'MEL', lat: -37.6690, lng: 144.8410 },
  { code: 'AKL', lat: -37.0082, lng: 174.7850 },
  // North America
  { code: 'JFK', lat: 40.6413, lng: -73.7781 },
  { code: 'LAX', lat: 33.9416, lng: -118.4085 },
  { code: 'SFO', lat: 37.6213, lng: -122.3790 },
  { code: 'ORD', lat: 41.9742, lng: -87.9073 },
  { code: 'MIA', lat: 25.7959, lng: -80.2870 },
  { code: 'MCO', lat: 28.4312, lng: -81.3081 },
  { code: 'LAS', lat: 36.0840, lng: -115.1537 },
  { code: 'SEA', lat: 47.4502, lng: -122.3088 },
  { code: 'BOS', lat: 42.3656, lng: -71.0096 },
  { code: 'IAD', lat: 38.9531, lng: -77.4565 },
  { code: 'DFW', lat: 32.8998, lng: -97.0403 },
  { code: 'ATL', lat: 33.6407, lng: -84.4277 },
  { code: 'DEN', lat: 39.8561, lng: -104.6737 },
  { code: 'YYZ', lat: 43.6777, lng: -79.6248 },
  { code: 'YVR', lat: 49.1967, lng: -123.1815 },
  // Africa & South America
  { code: 'CAI', lat: 30.1219, lng: 31.4056 },
  { code: 'CPT', lat: -33.9715, lng: 18.6021 },
  { code: 'JNB', lat: -26.1367, lng: 28.2411 },
  { code: 'NBO', lat: -1.3192, lng: 36.9278 },
  { code: 'GIG', lat: -22.8099, lng: -43.2506 },
  { code: 'GRU', lat: -23.4356, lng: -46.4731 },
  { code: 'MEX', lat: 19.4361, lng: -99.0719 },
];

function airportHaversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Finds the nearest major commercial airport IATA code from real geographic coordinates.
 * Used as an automatic fallback when a customer enters a town, suburb, district, or
 * region name that isn't directly listed in CITY_TO_IATA.
 */
export function resolveNearestAirportByCoords(
  lat: number | undefined | null,
  lng: number | undefined | null,
  maxDistanceKm = 500
): string | null {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    (lat === 0 && lng === 0)
  ) {
    return null;
  }

  let bestCode: string | null = null;
  let bestDist = Infinity;

  for (const airport of MAJOR_AIRPORTS_COORDS) {
    const dist = airportHaversineKm(lat, lng, airport.lat, airport.lng);
    if (dist < bestDist) {
      bestDist = dist;
      bestCode = airport.code;
    }
  }

  return bestCode && bestDist <= maxDistanceKm ? bestCode : null;
}

/**
 * Resolves a city/location string (or direct 3-letter IATA code) to a valid uppercase IATA code.
 * Checks all comma-separated segments and stripped administrative names (e.g. "Greater London",
 * "Bangalore Urban"). Returns null if no reliable IATA code can be determined.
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

  // 3. Match every comma-separated segment (exact and with admin qualifiers stripped)
  const parts = trimmed
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  for (const part of parts) {
    if (CITY_TO_IATA[part]) {
      return CITY_TO_IATA[part];
    }
    const cleaned = part
      .replace(/\b(greater|urban|rural|district|division|metropolitan|metro|county|province|region|suburb|city of|municipal|municipality)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned && CITY_TO_IATA[cleaned]) {
      return CITY_TO_IATA[cleaned];
    }
  }

  // 4. Substring match on known cities
  const keys = Object.keys(CITY_TO_IATA);
  for (const part of parts) {
    for (const key of keys) {
      if (part.includes(key)) {
        return CITY_TO_IATA[key];
      }
    }
  }
  for (const key of keys) {
    if (lower.includes(key)) {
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
