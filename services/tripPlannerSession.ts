/**
 * GoTrip AI — Centralized Trip Planner Session State
 *
 * Keeps flight offers, hotel availability results, AI recommendations, and
 * user selections persistent across all tabs (Overview, Itinerary, Accommodation,
 * Visa) for the entire lifetime of the active AI Planner workspace.
 *
 * RULES:
 * - Cleared when the entire AI Planner workspace closes or a new trip starts.
 * - Uses sessionStorage (optional snapshot recovery), NEVER permanent localStorage.
 * - Never stores API credentials, secrets, or sensitive tokens.
 */

import {
  DreamTripInput,
  DreamTripResult,
  FlightOffer,
  HotelAvailabilityResult,
  HotelRateOption,
} from '../types';

export type PlannerSectionStatus = 'idle' | 'loading' | 'success' | 'error';

export interface TripPlannerSessionState {
  sessionId: string;
  tripId?: string;
  tripInput: DreamTripInput | null;
  tripResult: DreamTripResult | null;
  flight: {
    status: PlannerSectionStatus;
    searchKey: string | null;
    offers: FlightOffer[];
    selectedOffer: FlightOffer | null;
    selectedAt?: string;
    error?: string | null;
  };
  accommodation: {
    status: PlannerSectionStatus;
    searchKey: string | null;
    hotels: HotelAvailabilityResult[];
    selectedHotel: HotelAvailabilityResult | null;
    selectedRate: HotelRateOption | null;
    selectedAt?: string;
    error?: string | null;
  };
  lastUpdated: string;
}

const SESSION_STORAGE_KEY = 'gotrip_active_planner_session_v1';

export function createEmptyPlannerSession(
  tripInput: DreamTripInput | null = null,
  tripResult: DreamTripResult | null = null
): TripPlannerSessionState {
  return {
    sessionId: `plan_sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    tripId: tripResult?.id,
    tripInput,
    tripResult,
    flight: {
      status: tripResult?.flightOffers && tripResult.flightOffers.length > 0 ? 'success' : 'idle',
      searchKey: null,
      offers: tripResult?.flightOffers || [],
      selectedOffer:
        tripResult?.flightOffers?.find((o) => o.id === tripResult.selectedOfferId) || null,
      error: null,
    },
    accommodation: {
      status: 'idle',
      searchKey: null,
      hotels: [],
      selectedHotel: null,
      selectedRate: null,
      error: null,
    },
    lastUpdated: new Date().toISOString(),
  };
}

export function buildFlightSearchKey(params: {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string;
  tripType: 'return' | 'one_way';
  travelers: number;
  cabinClass: string;
  maxConnections?: string;
}): string {
  return [
    params.origin.trim().toUpperCase(),
    params.destination.trim().toUpperCase(),
    params.departureDate.trim(),
    params.tripType === 'return' ? (params.returnDate || '').trim() : '',
    params.tripType,
    String(params.travelers),
    params.cabinClass,
    params.maxConnections || 'any',
  ].join('|');
}

export function buildHotelSearchKey(params: {
  destinationCode: string;
  checkIn: string;
  checkOut: string;
  rooms: number;
  adults: number;
  children: number;
}): string {
  return [
    params.destinationCode.trim().toUpperCase(),
    params.checkIn.trim(),
    params.checkOut.trim(),
    String(params.rooms),
    String(params.adults),
    String(params.children),
  ].join('|');
}

export function savePlannerSessionSnapshot(session: TripPlannerSessionState): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadPlannerSessionSnapshot(): TripPlannerSessionState | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.sessionId === 'string') {
        return parsed as TripPlannerSessionState;
      }
    }
  } catch {
    // Ignore malformed snapshot
  }
  return null;
}

export function clearPlannerSessionSnapshot(): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}
