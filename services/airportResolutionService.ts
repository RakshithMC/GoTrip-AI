/**
 * GoTrip AI — Universal Airport Resolution Service
 *
 * Resolves customer-entered place names (city, city+country, region, suburb,
 * airport name, or country-only) to verified commercial airports so customers
 * NEVER need to know or manually enter 3-letter IATA codes.
 *
 * STRICT RULES:
 * - Never fabricates IATA codes.
 * - Never picks a random airport for a country-only destination.
 * - Surfaces friendly selectable city options for country-only locations.
 * - Surfaces airport name options for multi-airport cities.
 */

import { resolveAirportCode, resolveNearestAirportByCoords } from './flightService';

export interface ResolvedAirport {
  iataCode: string;
  airportName: string;
  city: string;
  country: string;
  countryCode: string;
  source: 'verified_reference' | 'multi_airport_city' | 'nearest_coords' | 'explicit_code';
}

export interface CountryCityOption {
  city: string;
  country: string;
  countryCode: string;
  airportCode: string;
  airportName: string;
  hotelDestinationCode?: string;
}

export type AirportResolutionStatus =
  | 'resolved'
  | 'ambiguous'
  | 'country_only'
  | 'not_found';

export interface AirportResolutionResult {
  status: AirportResolutionStatus;
  selectedAirport: ResolvedAirport | null;
  options: ResolvedAirport[];
  suggestedCities: CountryCityOption[];
  message: string;
}

/** Major multi-airport metropolitan areas (user can switch by airport name) */
const MULTI_AIRPORT_CITIES: Record<string, ResolvedAirport[]> = {
  london: [
    { iataCode: 'LHR', airportName: 'London Heathrow Airport', city: 'London', country: 'United Kingdom', countryCode: 'GB', source: 'multi_airport_city' },
    { iataCode: 'LGW', airportName: 'London Gatwick Airport', city: 'London', country: 'United Kingdom', countryCode: 'GB', source: 'multi_airport_city' },
    { iataCode: 'STN', airportName: 'London Stansted Airport', city: 'London', country: 'United Kingdom', countryCode: 'GB', source: 'multi_airport_city' },
  ],
  'new york': [
    { iataCode: 'JFK', airportName: 'John F. Kennedy Intl Airport', city: 'New York', country: 'United States', countryCode: 'US', source: 'multi_airport_city' },
    { iataCode: 'EWR', airportName: 'Newark Liberty Intl Airport', city: 'New York', country: 'United States', countryCode: 'US', source: 'multi_airport_city' },
    { iataCode: 'LGA', airportName: 'LaGuardia Airport', city: 'New York', country: 'United States', countryCode: 'US', source: 'multi_airport_city' },
  ],
  paris: [
    { iataCode: 'CDG', airportName: 'Charles de Gaulle Airport', city: 'Paris', country: 'France', countryCode: 'FR', source: 'multi_airport_city' },
    { iataCode: 'ORY', airportName: 'Paris Orly Airport', city: 'Paris', country: 'France', countryCode: 'FR', source: 'multi_airport_city' },
  ],
  tokyo: [
    { iataCode: 'HND', airportName: 'Tokyo Haneda Airport', city: 'Tokyo', country: 'Japan', countryCode: 'JP', source: 'multi_airport_city' },
    { iataCode: 'NRT', airportName: 'Narita Intl Airport', city: 'Tokyo', country: 'Japan', countryCode: 'JP', source: 'multi_airport_city' },
  ],
  dubai: [
    { iataCode: 'DXB', airportName: 'Dubai Intl Airport', city: 'Dubai', country: 'United Arab Emirates', countryCode: 'AE', source: 'multi_airport_city' },
    { iataCode: 'DWC', airportName: 'Al Maktoum Intl Airport', city: 'Dubai', country: 'United Arab Emirates', countryCode: 'AE', source: 'multi_airport_city' },
  ],
  bangkok: [
    { iataCode: 'BKK', airportName: 'Suvarnabhumi Airport', city: 'Bangkok', country: 'Thailand', countryCode: 'TH', source: 'multi_airport_city' },
    { iataCode: 'DMK', airportName: 'Don Mueang Intl Airport', city: 'Bangkok', country: 'Thailand', countryCode: 'TH', source: 'multi_airport_city' },
  ],
  milan: [
    { iataCode: 'MXP', airportName: 'Milan Malpensa Airport', city: 'Milan', country: 'Italy', countryCode: 'IT', source: 'multi_airport_city' },
    { iataCode: 'LIN', airportName: 'Milan Linate Airport', city: 'Milan', country: 'Italy', countryCode: 'IT', source: 'multi_airport_city' },
  ],
  chicago: [
    { iataCode: 'ORD', airportName: "O'Hare Intl Airport", city: 'Chicago', country: 'United States', countryCode: 'US', source: 'multi_airport_city' },
    { iataCode: 'MDW', airportName: 'Midway Intl Airport', city: 'Chicago', country: 'United States', countryCode: 'US', source: 'multi_airport_city' },
  ],
  istanbul: [
    { iataCode: 'IST', airportName: 'Istanbul Airport', city: 'Istanbul', country: 'Turkey', countryCode: 'TR', source: 'multi_airport_city' },
    { iataCode: 'SAW', airportName: 'Sabiha Gökçen Intl Airport', city: 'Istanbul', country: 'Turkey', countryCode: 'TR', source: 'multi_airport_city' },
  ],
  shanghai: [
    { iataCode: 'PVG', airportName: 'Shanghai Pudong Intl Airport', city: 'Shanghai', country: 'China', countryCode: 'CN', source: 'multi_airport_city' },
    { iataCode: 'SHA', airportName: 'Shanghai Hongqiao Intl Airport', city: 'Shanghai', country: 'China', countryCode: 'CN', source: 'multi_airport_city' },
  ],
  beijing: [
    { iataCode: 'PEK', airportName: 'Beijing Capital Intl Airport', city: 'Beijing', country: 'China', countryCode: 'CN', source: 'multi_airport_city' },
    { iataCode: 'PKX', airportName: 'Beijing Daxing Intl Airport', city: 'Beijing', country: 'China', countryCode: 'CN', source: 'multi_airport_city' },
  ],
  seoul: [
    { iataCode: 'ICN', airportName: 'Incheon Intl Airport', city: 'Seoul', country: 'South Korea', countryCode: 'KR', source: 'multi_airport_city' },
    { iataCode: 'GMP', airportName: 'Gimpo Intl Airport', city: 'Seoul', country: 'South Korea', countryCode: 'KR', source: 'multi_airport_city' },
  ],
  rome: [
    { iataCode: 'FCO', airportName: 'Leonardo da Vinci–Fiumicino Airport', city: 'Rome', country: 'Italy', countryCode: 'IT', source: 'multi_airport_city' },
    { iataCode: 'CIA', airportName: 'Rome Ciampino Airport', city: 'Rome', country: 'Italy', countryCode: 'IT', source: 'multi_airport_city' },
  ],
  toronto: [
    { iataCode: 'YYZ', airportName: 'Toronto Pearson Intl Airport', city: 'Toronto', country: 'Canada', countryCode: 'CA', source: 'multi_airport_city' },
    { iataCode: 'YTZ', airportName: 'Billy Bishop Toronto City Airport', city: 'Toronto', country: 'Canada', countryCode: 'CA', source: 'multi_airport_city' },
  ],
  'los angeles': [
    { iataCode: 'LAX', airportName: 'Los Angeles Intl Airport', city: 'Los Angeles', country: 'United States', countryCode: 'US', source: 'multi_airport_city' },
    { iataCode: 'BUR', airportName: 'Hollywood Burbank Airport', city: 'Los Angeles', country: 'United States', countryCode: 'US', source: 'multi_airport_city' },
  ],
};

/** Friendly airport display names keyed by IATA code */
const AIRPORT_NAMES: Record<string, { name: string; city: string; country: string; countryCode: string }> = {
  BLR: { name: 'Kempegowda Intl Airport', city: 'Bengaluru', country: 'India', countryCode: 'IN' },
  BOM: { name: 'Chhatrapati Shivaji Maharaj Intl', city: 'Mumbai', country: 'India', countryCode: 'IN' },
  DEL: { name: 'Indira Gandhi Intl Airport', city: 'New Delhi', country: 'India', countryCode: 'IN' },
  HYD: { name: 'Rajiv Gandhi Intl Airport', city: 'Hyderabad', country: 'India', countryCode: 'IN' },
  MAA: { name: 'Chennai Intl Airport', city: 'Chennai', country: 'India', countryCode: 'IN' },
  CCU: { name: 'Netaji Subhas Chandra Bose Intl', city: 'Kolkata', country: 'India', countryCode: 'IN' },
  COK: { name: 'Cochin Intl Airport', city: 'Kochi', country: 'India', countryCode: 'IN' },
  GOI: { name: 'Goa Dabolim Airport', city: 'Goa', country: 'India', countryCode: 'IN' },
  PNQ: { name: 'Pune Airport', city: 'Pune', country: 'India', countryCode: 'IN' },
  AMD: { name: 'Sardar Vallabhbhai Patel Intl', city: 'Ahmedabad', country: 'India', countryCode: 'IN' },
  JAI: { name: 'Jaipur Intl Airport', city: 'Jaipur', country: 'India', countryCode: 'IN' },
  DXB: { name: 'Dubai Intl Airport', city: 'Dubai', country: 'United Arab Emirates', countryCode: 'AE' },
  AUH: { name: 'Zayed Intl Airport', city: 'Abu Dhabi', country: 'United Arab Emirates', countryCode: 'AE' },
  SHJ: { name: 'Sharjah Intl Airport', city: 'Sharjah', country: 'United Arab Emirates', countryCode: 'AE' },
  SIN: { name: 'Singapore Changi Airport', city: 'Singapore', country: 'Singapore', countryCode: 'SG' },
  KUL: { name: 'Kuala Lumpur Intl Airport', city: 'Kuala Lumpur', country: 'Malaysia', countryCode: 'MY' },
  LHR: { name: 'London Heathrow Airport', city: 'London', country: 'United Kingdom', countryCode: 'GB' },
  LGW: { name: 'London Gatwick Airport', city: 'London', country: 'United Kingdom', countryCode: 'GB' },
  MAN: { name: 'Manchester Airport', city: 'Manchester', country: 'United Kingdom', countryCode: 'GB' },
  EDI: { name: 'Edinburgh Airport', city: 'Edinburgh', country: 'United Kingdom', countryCode: 'GB' },
  CDG: { name: 'Charles de Gaulle Airport', city: 'Paris', country: 'France', countryCode: 'FR' },
  HND: { name: 'Tokyo Haneda Airport', city: 'Tokyo', country: 'Japan', countryCode: 'JP' },
  NRT: { name: 'Narita Intl Airport', city: 'Tokyo', country: 'Japan', countryCode: 'JP' },
  BKK: { name: 'Suvarnabhumi Airport', city: 'Bangkok', country: 'Thailand', countryCode: 'TH' },
  HKT: { name: 'Phuket Intl Airport', city: 'Phuket', country: 'Thailand', countryCode: 'TH' },
  DPS: { name: 'Ngurah Rai Intl Airport', city: 'Bali', country: 'Indonesia', countryCode: 'ID' },
  JFK: { name: 'John F. Kennedy Intl Airport', city: 'New York', country: 'United States', countryCode: 'US' },
  LAX: { name: 'Los Angeles Intl Airport', city: 'Los Angeles', country: 'United States', countryCode: 'US' },
  SFO: { name: 'San Francisco Intl Airport', city: 'San Francisco', country: 'United States', countryCode: 'US' },
  LOS: { name: 'Murtala Muhammed Intl Airport', city: 'Lagos', country: 'Nigeria', countryCode: 'NG' },
  ABV: { name: 'Nnamdi Azikiwe Intl Airport', city: 'Abuja', country: 'Nigeria', countryCode: 'NG' },
  PHC: { name: 'Port Harcourt Intl Airport', city: 'Port Harcourt', country: 'Nigeria', countryCode: 'NG' },
  NBO: { name: 'Jomo Kenyatta Intl Airport', city: 'Nairobi', country: 'Kenya', countryCode: 'KE' },
  SYD: { name: 'Sydney Kingsford Smith Airport', city: 'Sydney', country: 'Australia', countryCode: 'AU' },
  MEL: { name: 'Melbourne Airport', city: 'Melbourne', country: 'Australia', countryCode: 'AU' },
  FCO: { name: 'Leonardo da Vinci–Fiumicino', city: 'Rome', country: 'Italy', countryCode: 'IT' },
  BCN: { name: 'Barcelona–El Prat Airport', city: 'Barcelona', country: 'Spain', countryCode: 'ES' },
  MAD: { name: 'Adolfo Suárez Madrid–Barajas', city: 'Madrid', country: 'Spain', countryCode: 'ES' },
  AMS: { name: 'Amsterdam Schiphol Airport', city: 'Amsterdam', country: 'Netherlands', countryCode: 'NL' },
  FRA: { name: 'Frankfurt Airport', city: 'Frankfurt', country: 'Germany', countryCode: 'DE' },
  DOH: { name: 'Hamad Intl Airport', city: 'Doha', country: 'Qatar', countryCode: 'QA' },
  CMB: { name: 'Bandaranaike Intl Airport', city: 'Colombo', country: 'Sri Lanka', countryCode: 'LK' },
  MLE: { name: 'Velana Intl Airport', city: 'Malé', country: 'Maldives', countryCode: 'MV' },
  PVG: { name: 'Shanghai Pudong Intl Airport', city: 'Shanghai', country: 'China', countryCode: 'CN' },
  SHA: { name: 'Shanghai Hongqiao Intl Airport', city: 'Shanghai', country: 'China', countryCode: 'CN' },
  PEK: { name: 'Beijing Capital Intl Airport', city: 'Beijing', country: 'China', countryCode: 'CN' },
  PKX: { name: 'Beijing Daxing Intl Airport', city: 'Beijing', country: 'China', countryCode: 'CN' },
  ICN: { name: 'Incheon Intl Airport', city: 'Seoul', country: 'South Korea', countryCode: 'KR' },
  GMP: { name: 'Gimpo Intl Airport', city: 'Seoul', country: 'South Korea', countryCode: 'KR' },
  CIA: { name: 'Rome Ciampino Airport', city: 'Rome', country: 'Italy', countryCode: 'IT' },
  YYZ: { name: 'Toronto Pearson Intl Airport', city: 'Toronto', country: 'Canada', countryCode: 'CA' },
  YTZ: { name: 'Billy Bishop Toronto City Airport', city: 'Toronto', country: 'Canada', countryCode: 'CA' },
  BUR: { name: 'Hollywood Burbank Airport', city: 'Los Angeles', country: 'United States', countryCode: 'US' },
  BER: { name: 'Berlin Brandenburg Airport', city: 'Berlin', country: 'Germany', countryCode: 'DE' },
  RUH: { name: 'King Khalid Intl Airport', city: 'Riyadh', country: 'Saudi Arabia', countryCode: 'SA' },
  CPT: { name: 'Cape Town Intl Airport', city: 'Cape Town', country: 'South Africa', countryCode: 'ZA' },
  MEX: { name: 'Benito Juárez Intl Airport', city: 'Mexico City', country: 'Mexico', countryCode: 'MX' },
  CUN: { name: 'Cancún Intl Airport', city: 'Cancun', country: 'Mexico', countryCode: 'MX' },
  GDL: { name: 'Guadalajara Intl Airport', city: 'Guadalajara', country: 'Mexico', countryCode: 'MX' },
};

/** Selectable major cities for country-only selections (never guesses a random airport) */
const COUNTRY_CITY_OPTIONS: Record<string, CountryCityOption[]> = {
  NG: [
    { city: 'Lagos', country: 'Nigeria', countryCode: 'NG', airportCode: 'LOS', airportName: 'Murtala Muhammed Intl Airport', hotelDestinationCode: 'LOS' },
    { city: 'Abuja', country: 'Nigeria', countryCode: 'NG', airportCode: 'ABV', airportName: 'Nnamdi Azikiwe Intl Airport', hotelDestinationCode: 'ABV' },
    { city: 'Kano', country: 'Nigeria', countryCode: 'NG', airportCode: 'KAN', airportName: 'Mallam Aminu Kano Intl Airport' },
    { city: 'Port Harcourt', country: 'Nigeria', countryCode: 'NG', airportCode: 'PHC', airportName: 'Port Harcourt Intl Airport' },
  ],
  IN: [
    { city: 'Bengaluru', country: 'India', countryCode: 'IN', airportCode: 'BLR', airportName: 'Kempegowda Intl Airport', hotelDestinationCode: 'BLR' },
    { city: 'Mumbai', country: 'India', countryCode: 'IN', airportCode: 'BOM', airportName: 'Chhatrapati Shivaji Maharaj Intl', hotelDestinationCode: 'BOM' },
    { city: 'New Delhi', country: 'India', countryCode: 'IN', airportCode: 'DEL', airportName: 'Indira Gandhi Intl Airport', hotelDestinationCode: 'DEL' },
    { city: 'Goa', country: 'India', countryCode: 'IN', airportCode: 'GOI', airportName: 'Goa Dabolim Airport', hotelDestinationCode: 'GOI' },
    { city: 'Hyderabad', country: 'India', countryCode: 'IN', airportCode: 'HYD', airportName: 'Rajiv Gandhi Intl Airport', hotelDestinationCode: 'HYD' },
    { city: 'Chennai', country: 'India', countryCode: 'IN', airportCode: 'MAA', airportName: 'Chennai Intl Airport', hotelDestinationCode: 'MAA' },
  ],
  AE: [
    { city: 'Dubai', country: 'United Arab Emirates', countryCode: 'AE', airportCode: 'DXB', airportName: 'Dubai Intl Airport', hotelDestinationCode: 'DXB' },
    { city: 'Abu Dhabi', country: 'United Arab Emirates', countryCode: 'AE', airportCode: 'AUH', airportName: 'Zayed Intl Airport', hotelDestinationCode: 'AUH' },
    { city: 'Sharjah', country: 'United Arab Emirates', countryCode: 'AE', airportCode: 'SHJ', airportName: 'Sharjah Intl Airport', hotelDestinationCode: 'SHJ' },
  ],
  GB: [
    { city: 'London', country: 'United Kingdom', countryCode: 'GB', airportCode: 'LHR', airportName: 'London Heathrow Airport', hotelDestinationCode: 'LON' },
    { city: 'Manchester', country: 'United Kingdom', countryCode: 'GB', airportCode: 'MAN', airportName: 'Manchester Airport', hotelDestinationCode: 'MAN' },
    { city: 'Edinburgh', country: 'United Kingdom', countryCode: 'GB', airportCode: 'EDI', airportName: 'Edinburgh Airport', hotelDestinationCode: 'EDI' },
  ],
  US: [
    { city: 'New York', country: 'United States', countryCode: 'US', airportCode: 'JFK', airportName: 'John F. Kennedy Intl Airport', hotelDestinationCode: 'NYC' },
    { city: 'Los Angeles', country: 'United States', countryCode: 'US', airportCode: 'LAX', airportName: 'Los Angeles Intl Airport', hotelDestinationCode: 'LAX' },
    { city: 'San Francisco', country: 'United States', countryCode: 'US', airportCode: 'SFO', airportName: 'San Francisco Intl Airport', hotelDestinationCode: 'SFO' },
    { city: 'Miami', country: 'United States', countryCode: 'US', airportCode: 'MIA', airportName: 'Miami Intl Airport', hotelDestinationCode: 'MIA' },
    { city: 'Chicago', country: 'United States', countryCode: 'US', airportCode: 'ORD', airportName: "O'Hare Intl Airport", hotelDestinationCode: 'CHI' },
  ],
  MY: [
    { city: 'Kuala Lumpur', country: 'Malaysia', countryCode: 'MY', airportCode: 'KUL', airportName: 'Kuala Lumpur Intl Airport', hotelDestinationCode: 'KUL' },
    { city: 'Penang', country: 'Malaysia', countryCode: 'MY', airportCode: 'PEN', airportName: 'Penang Intl Airport', hotelDestinationCode: 'PEN' },
    { city: 'Langkawi', country: 'Malaysia', countryCode: 'MY', airportCode: 'LGK', airportName: 'Langkawi Intl Airport', hotelDestinationCode: 'LGK' },
  ],
  FR: [
    { city: 'Paris', country: 'France', countryCode: 'FR', airportCode: 'CDG', airportName: 'Charles de Gaulle Airport', hotelDestinationCode: 'PAR' },
    { city: 'Nice', country: 'France', countryCode: 'FR', airportCode: 'NCE', airportName: 'Nice Côte d’Azur Airport', hotelDestinationCode: 'NCE' },
  ],
  JP: [
    { city: 'Tokyo', country: 'Japan', countryCode: 'JP', airportCode: 'HND', airportName: 'Tokyo Haneda Airport', hotelDestinationCode: 'TYO' },
    { city: 'Osaka', country: 'Japan', countryCode: 'JP', airportCode: 'KIX', airportName: 'Kansai Intl Airport', hotelDestinationCode: 'OSA' },
  ],
  TH: [
    { city: 'Bangkok', country: 'Thailand', countryCode: 'TH', airportCode: 'BKK', airportName: 'Suvarnabhumi Airport', hotelDestinationCode: 'BKK' },
    { city: 'Phuket', country: 'Thailand', countryCode: 'TH', airportCode: 'HKT', airportName: 'Phuket Intl Airport', hotelDestinationCode: 'HKT' },
  ],
  SG: [
    { city: 'Singapore', country: 'Singapore', countryCode: 'SG', airportCode: 'SIN', airportName: 'Singapore Changi Airport', hotelDestinationCode: 'SIN' },
  ],
  CN: [
    { city: 'Shanghai', country: 'China', countryCode: 'CN', airportCode: 'PVG', airportName: 'Shanghai Pudong Intl Airport', hotelDestinationCode: 'SHA' },
    { city: 'Beijing', country: 'China', countryCode: 'CN', airportCode: 'PEK', airportName: 'Beijing Capital Intl Airport', hotelDestinationCode: 'BJS' },
    { city: 'Guangzhou', country: 'China', countryCode: 'CN', airportCode: 'CAN', airportName: 'Guangzhou Baiyun Intl Airport', hotelDestinationCode: 'CAN' },
  ],
  KR: [
    { city: 'Seoul', country: 'South Korea', countryCode: 'KR', airportCode: 'ICN', airportName: 'Incheon Intl Airport', hotelDestinationCode: 'SEL' },
  ],
  CA: [
    { city: 'Toronto', country: 'Canada', countryCode: 'CA', airportCode: 'YYZ', airportName: 'Toronto Pearson Intl Airport', hotelDestinationCode: 'YTO' },
    { city: 'Vancouver', country: 'Canada', countryCode: 'CA', airportCode: 'YVR', airportName: 'Vancouver Intl Airport', hotelDestinationCode: 'YVR' },
  ],
  ZA: [
    { city: 'Cape Town', country: 'South Africa', countryCode: 'ZA', airportCode: 'CPT', airportName: 'Cape Town Intl Airport', hotelDestinationCode: 'CPT' },
  ],
  KE: [
    { city: 'Nairobi', country: 'Kenya', countryCode: 'KE', airportCode: 'NBO', airportName: 'Jomo Kenyatta Intl Airport', hotelDestinationCode: 'NBO' },
  ],
  MX: [
    { city: 'Mexico City', country: 'Mexico', countryCode: 'MX', airportCode: 'MEX', airportName: 'Benito Juárez Intl Airport' },
    { city: 'Cancun', country: 'Mexico', countryCode: 'MX', airportCode: 'CUN', airportName: 'Cancún Intl Airport' },
    { city: 'Guadalajara', country: 'Mexico', countryCode: 'MX', airportCode: 'GDL', airportName: 'Guadalajara Intl Airport' },
  ],
};

export function getSuggestedCitiesForCountry(countryCode?: string | null): CountryCityOption[] {
  if (!countryCode) return [];
  return COUNTRY_CITY_OPTIONS[countryCode.trim().toUpperCase()] || [];
}

export function getAirportDisplayLabel(iataCode: string | undefined | null): string {
  const code = (iataCode || '').trim().toUpperCase();
  if (!code) return '';
  const info = AIRPORT_NAMES[code];
  return info ? `${info.name} (${code})` : code;
}

export function getMultiAirportOptions(locationName?: string | null): ResolvedAirport[] {
  if (!locationName) return [];
  const lower = locationName.toLowerCase();
  for (const [cityKey, options] of Object.entries(MULTI_AIRPORT_CITIES)) {
    if (lower.includes(cityKey)) {
      return options;
    }
  }
  return [];
}

/**
 * Universal location → airport resolver.
 * Never fabricates IATA codes or chooses a random airport for country-only selections.
 */
export function resolveAirportForLocation(params: {
  displayName?: string | null;
  countryCode?: string | null;
  isCountryOnly?: boolean;
  explicitAirportCode?: string | null;
  lat?: number | null;
  lng?: number | null;
}): AirportResolutionResult {
  const name = (params.displayName || '').trim();
  const explicit = (params.explicitAirportCode || '').trim().toUpperCase();

  if (params.isCountryOnly) {
    const cities = getSuggestedCitiesForCountry(params.countryCode);
    return {
      status: 'country_only',
      selectedAirport: null,
      options: [],
      suggestedCities: cities,
      message: name
        ? `Select a city in ${name} to continue.`
        : 'Select a specific city to continue.',
    };
  }

  // Multi-airport metropolitan area
  const multi = getMultiAirportOptions(name);
  if (multi.length > 1) {
    const chosen = (explicit && multi.find((m) => m.iataCode === explicit)) || multi[0];
    return {
      status: 'resolved',
      selectedAirport: chosen,
      options: multi,
      suggestedCities: [],
      message: `Using ${chosen.airportName} (${chosen.iataCode}). Multiple airports serve this city.`,
    };
  }

  // Explicit or reference code match
  const code =
    (/^[A-Z]{3}$/.test(explicit) ? explicit : null) ||
    resolveAirportCode(name) ||
    resolveNearestAirportByCoords(params.lat, params.lng);

  if (code) {
    const info = AIRPORT_NAMES[code];
    const airport: ResolvedAirport = info
      ? {
          iataCode: code,
          airportName: info.name,
          city: info.city,
          country: info.country,
          countryCode: info.countryCode,
          source: /^[A-Z]{3}$/.test(explicit) ? 'explicit_code' : 'verified_reference',
        }
      : {
          iataCode: code,
          airportName: `${name.split(',')[0] || code} Airport`,
          city: name.split(',')[0] || code,
          country: params.countryCode || '',
          countryCode: params.countryCode || '',
          source: 'nearest_coords',
        };
    return {
      status: 'resolved',
      selectedAirport: airport,
      options: [airport],
      suggestedCities: [],
      message: `Auto-selected ${airport.airportName} (${airport.iataCode}).`,
    };
  }

  return {
    status: 'not_found',
    selectedAirport: null,
    options: [],
    suggestedCities: getSuggestedCitiesForCountry(params.countryCode),
    message: name
      ? `We couldn't automatically match an airport for "${name}". Please choose a nearby city.`
      : 'Please select a departure or destination city in the AI Planner.',
  };
}
