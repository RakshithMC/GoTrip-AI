/**
 * GoTrip AI — Personalized AI Hotel Recommendation Engine
 *
 * Deterministic, transparent, evidence-grounded hotel scoring and automatic
 * selection engine for real Hotelbeds availability responses.
 *
 * STRICT RULES:
 * - Never fabricates ratings, amenities, coordinates, distances, meals, or cancellation terms.
 * - Uses actual Hotelbeds total stay prices (sellingRate ?? net) — never multiplies by nights.
 * - Never treats missing data as negative; renormalizes weights over available factors only.
 * - Disqualifies rooms whose occupancy cannot accommodate the requested party.
 * - Explicit user preferences always override learned preferences.
 * - Learned preferences apply only when enabled, not suppressed, and stable (>= 3 obs).
 * - Recommendation & selection ONLY — never executes bookings or payments.
 */

import {
  DailyItinerary,
  HotelAvailabilityResult,
  HotelRateOption,
  HotelRoomOption,
  TripTheme,
  UserPreferences,
} from '../types';
import {
  ExchangeRateTable,
  convertProviderAmount,
  formatExactCurrency,
} from './currencyService';
import { LearnedPreferenceProfile } from './preferenceLearningService';

export const HOTEL_RECOMMENDATION_WEIGHTS = {
  budget: 25,
  quality: 20,
  location: 20,
  preferences: 15,
  amenities: 10,
  roomBoard: 5,
  cancellation: 5,
} as const;

export type HotelScoreFactorKey = keyof typeof HOTEL_RECOMMENDATION_WEIGHTS;

export type HotelSelectionSource = 'ai_recommended' | 'manual';

export interface HotelFactorScore {
  factor: HotelScoreFactorKey;
  label: string;
  weight: number;
  /** 0..100 normalized score for this factor, or null if data was unavailable */
  score: number | null;
  available: boolean;
  reason: string | null;
}

export interface HotelRecommendationReason {
  factor: HotelScoreFactorKey;
  text: string;
  evidenceType:
    | 'verified_provider_data'
    | 'calculated_geographic_information'
    | 'user_provided_information'
    | 'estimated_information'
    | 'unavailable_information';
}

export interface HotelRateCandidate {
  room: HotelRoomOption;
  rate: HotelRateOption;
  originalAmount: number;
  originalCurrency: string;
  displayAmount: number;
  displayCurrency: string;
  isConverted: boolean;
  rateUnavailable: boolean;
}

export interface RankedHotelRecommendation {
  hotel: HotelAvailabilityResult;
  bestRoom: HotelRoomOption;
  bestRate: HotelRateOption;
  bestCandidate: HotelRateCandidate;
  eligibleRateCandidates: HotelRateCandidate[];
  /** Normalized 0..100 weighted score across available factors only */
  score: number;
  availableWeightTotal: number;
  factorBreakdown: HotelFactorScore[];
  reasons: HotelRecommendationReason[];
  unavailableFactors: HotelScoreFactorKey[];
  missingDataWarnings: string[];
  isWithinBudget: boolean | null;
  isVerified: boolean;
}

export interface SelectedHotelState {
  hotelCode: number;
  hotelName: string;
  roomCode: string;
  roomName: string;
  rateKey: string;
  rate: HotelRateOption;
  originalAmount: number;
  originalCurrency: string;
  isVerified: boolean;
  selectionSource: HotelSelectionSource;
  recommendationScore?: number;
  reasons?: HotelRecommendationReason[];
}

export interface HotelRecommendationContext {
  hotels: HotelAvailabilityResult[];
  userPreferences?: UserPreferences | null;
  learnedPreferences?: LearnedPreferenceProfile | null;
  destinationName: string;
  tripTheme?: TripTheme | string;
  requestedRooms: number;
  requestedAdults: number;
  requestedChildren: number;
  tripDays: number;
  plannedBudget?: number;
  selectedFlightCostInTargetCurrency?: number | null;
  estimatedOtherExpensesInTargetCurrency?: number | null;
  targetCurrency: string;
  fxTables?: Record<string, ExchangeRateTable | null>;
  itinerary?: DailyItinerary[];
  /** Optional rateKeys excluded because CheckRate failed/became unavailable */
  excludedRateKeys?: Set<string>;
  /** Optional rateKeys confirmed via CheckRate */
  verifiedRateKeys?: Set<string>;
  /** Optional verified rates map (overrides price/policy display without mutating original response) */
  verifiedRatesByKey?: Record<string, HotelRateOption>;
}

export interface HotelBudgetContext {
  plannedBudget: number | null;
  accommodationBudget: number | null;
  budgetSource: 'user_defined' | 'derived_from_trip_budget' | 'unavailable';
  currency: string;
  note: string;
}

export interface HotelRecommendationResult {
  rankedHotels: RankedHotelRecommendation[];
  recommendedHotel: RankedHotelRecommendation | null;
  ineligibleHotels: { hotel: HotelAvailabilityResult; reason: string }[];
  budgetContext: HotelBudgetContext;
}

const THEME_AMENITY_KEYWORDS: Record<string, string[]> = {
  relax: ['spa', 'pool', 'swimming', 'resort', 'sauna', 'wellness', 'massage', 'beach', 'garden', 'terrace'],
  adventure: ['tour', 'bike', 'bicycle', 'hik', 'gym', 'fitness', 'excursion', 'shuttle', 'parking', 'storage'],
  romantic: ['spa', 'rooftop', 'balcony', 'bar', 'lounge', 'restaurant', 'pool', 'jacuzzi', 'suite', 'view'],
  family: ['family', 'kids', 'child', 'playground', 'pool', 'babysit', 'kitchen', 'breakfast', 'laundry', 'parking'],
};

const PREFERENCE_AMENITY_KEYWORDS: Record<string, string[]> = {
  nature: ['garden', 'terrace', 'park', 'beach', 'balcony', 'view'],
  food: ['restaurant', 'dining', 'breakfast', 'cafe', 'bar', 'buffet'],
  relaxation: ['spa', 'pool', 'sauna', 'wellness', 'massage', 'lounge'],
  adventure: ['gym', 'fitness', 'tour', 'bike', 'excursion', 'shuttle'],
  'family activities': ['family', 'kids', 'child', 'playground', 'pool', 'babysit'],
  shopping: ['shuttle', 'parking', 'wifi', 'central', 'concierge'],
  beaches: ['beach', 'pool', 'towel', 'terrace'],
  nightlife: ['bar', 'lounge', 'rooftop', '24-hour', 'night'],
  architecture: ['historic', 'terrace', 'rooftop', 'view'],
  culture: ['tour', 'concierge', 'library', 'central'],
  history: ['historic', 'tour', 'concierge'],
  photography: ['rooftop', 'terrace', 'balcony', 'view', 'garden'],
};

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getItineraryCentroid(itinerary?: DailyItinerary[]): { lat: number; lng: number } | null {
  if (!itinerary || itinerary.length === 0) return null;
  const coords: { lat: number; lng: number }[] = [];
  for (const day of itinerary) {
    for (const act of day.activities || []) {
      if (
        typeof act.latitude === 'number' &&
        typeof act.longitude === 'number' &&
        Number.isFinite(act.latitude) &&
        Number.isFinite(act.longitude) &&
        !(act.latitude === 0 && act.longitude === 0)
      ) {
        coords.push({ lat: act.latitude, lng: act.longitude });
      }
    }
  }
  if (coords.length === 0) return null;
  const sum = coords.reduce((acc, c) => ({ lat: acc.lat + c.lat, lng: acc.lng + c.lng }), { lat: 0, lng: 0 });
  return { lat: sum.lat / coords.length, lng: sum.lng / coords.length };
}

function deriveBudgetContext(ctx: HotelRecommendationContext): HotelBudgetContext {
  const currency = (ctx.targetCurrency || 'INR').trim().toUpperCase();
  const planned = typeof ctx.plannedBudget === 'number' && ctx.plannedBudget > 0 ? ctx.plannedBudget : null;

  if (planned === null) {
    return {
      plannedBudget: null,
      accommodationBudget: null,
      budgetSource: 'unavailable',
      currency,
      note: 'No trip budget provided; budget suitability was excluded from scoring.',
    };
  }

  const flightCost =
    typeof ctx.selectedFlightCostInTargetCurrency === 'number' && ctx.selectedFlightCostInTargetCurrency > 0
      ? ctx.selectedFlightCostInTargetCurrency
      : 0;
  const otherExpenses =
    typeof ctx.estimatedOtherExpensesInTargetCurrency === 'number' && ctx.estimatedOtherExpensesInTargetCurrency > 0
      ? ctx.estimatedOtherExpensesInTargetCurrency
      : 0;

  // Derived share: remaining budget minus non-hotel items, capped at 60% when no explicit breakdown exists
  let derived: number;
  if (flightCost > 0 || otherExpenses > 0) {
    derived = Math.max(0, planned - flightCost - otherExpenses);
    // If otherExpenses weren't subtracted, keep a prudent accommodation share (~45% of post-flight budget)
    if (otherExpenses === 0 && flightCost > 0) {
      derived = Math.max(0, (planned - flightCost) * 0.45);
    }
  } else {
    derived = planned * 0.35;
  }

  return {
    plannedBudget: planned,
    accommodationBudget: Math.round(derived),
    budgetSource: 'derived_from_trip_budget',
    currency,
    note: `Estimated accommodation allocation (${formatExactCurrency(Math.round(derived), currency)}) derived from your ${formatExactCurrency(planned, currency)} trip budget${flightCost > 0 ? ' after selected flight cost' : ''}.`,
  };
}

function isRateOccupancyCompatible(
  rate: HotelRateOption,
  requestedRooms: number,
  requestedAdults: number,
  requestedChildren: number
): boolean {
  if (rate.rooms < requestedRooms) return false;
  if (rate.adults < requestedAdults) return false;
  if (rate.children < requestedChildren) return false;
  return true;
}

function getBoardScore(rate: HotelRateOption): { score: number; label: string } {
  const text = `${rate.boardCode || ''} ${rate.boardName || ''}`.toLowerCase();
  if (text.includes('all inclusive') || text.includes('ai')) return { score: 100, label: rate.boardName };
  if (text.includes('full board') || text.includes('fb')) return { score: 90, label: rate.boardName };
  if (text.includes('half board') || text.includes('hb')) return { score: 85, label: rate.boardName };
  if (text.includes('breakfast') || text.includes('bb')) return { score: 80, label: rate.boardName };
  if (text.includes('room only') || text.includes('ro')) return { score: 50, label: rate.boardName };
  return { score: 60, label: rate.boardName || 'Board basis not specified' };
}

function getCancellationScore(rate: HotelRateOption): {
  score: number | null;
  reason: string | null;
} {
  const rateClass = (rate.rateClass || '').toUpperCase();
  if (rateClass === 'NRF') {
    return { score: 20, reason: 'Non-refundable rate — lower cancellation flexibility.' };
  }
  if (rate.cancellationPolicies && rate.cancellationPolicies.length > 0) {
    const earliest = [...rate.cancellationPolicies].sort(
      (a, b) => new Date(a.from).getTime() - new Date(b.from).getTime()
    )[0];
    const penaltyStart = new Date(earliest.from).getTime();
    const daysAway = Number.isFinite(penaltyStart)
      ? Math.floor((penaltyStart - Date.now()) / (24 * 60 * 60 * 1000))
      : 0;
    if (daysAway >= 7) {
      return { score: 95, reason: 'Flexible cancellation available well ahead of check-in.' };
    }
    if (daysAway >= 1) {
      return { score: 75, reason: 'Cancellation available prior to the provider penalty deadline.' };
    }
    return { score: 45, reason: 'Cancellation penalty window is active or imminent.' };
  }
  if (rateClass === 'NOR') {
    return { score: null, reason: null };
  }
  return { score: null, reason: null };
}

function scoreBudget(
  candidate: HotelRateCandidate,
  budgetContext: HotelBudgetContext
): { score: number | null; isWithinBudget: boolean | null; reason: string | null } {
  if (budgetContext.accommodationBudget === null || budgetContext.accommodationBudget <= 0) {
    return { score: null, isWithinBudget: null, reason: null };
  }
  if (candidate.rateUnavailable) {
    return { score: null, isWithinBudget: null, reason: null };
  }

  const price = candidate.displayAmount;
  const target = budgetContext.accommodationBudget;
  const ratio = price / target;

  if (ratio <= 0.85) {
    return {
      score: 100,
      isWithinBudget: true,
      reason: `Fits comfortably within your estimated accommodation budget (${formatExactCurrency(target, budgetContext.currency)}).`,
    };
  }
  if (ratio <= 1.0) {
    return {
      score: Math.round(95 - (ratio - 0.85) * 100),
      isWithinBudget: true,
      reason: `Fits within your estimated accommodation budget (${formatExactCurrency(target, budgetContext.currency)}).`,
    };
  }
  if (ratio <= 1.25) {
    return {
      score: Math.max(40, Math.round(75 - (ratio - 1.0) * 140)),
      isWithinBudget: false,
      reason: `Slightly exceeds the estimated accommodation allocation (${formatExactCurrency(target, budgetContext.currency)}).`,
    };
  }
  return {
    score: Math.max(10, Math.round(40 - (ratio - 1.25) * 40)),
    isWithinBudget: false,
    reason: `Exceeds your estimated accommodation allocation (${formatExactCurrency(target, budgetContext.currency)}).`,
  };
}

function scoreAmenitiesAndTheme(
  amenities: string[],
  tripTheme?: string
): { score: number | null; matched: string[]; reason: string | null } {
  if (!amenities || amenities.length === 0) {
    return { score: null, matched: [], reason: null };
  }
  const normalizedAmenities = amenities.map((a) => a.toLowerCase());
  const themeKey = (tripTheme || '').trim().toLowerCase();
  const themeKeywords = THEME_AMENITY_KEYWORDS[themeKey] || [];

  const matchedSet = new Set<string>();
  for (let i = 0; i < amenities.length; i++) {
    const lower = normalizedAmenities[i];
    if (themeKeywords.some((kw) => lower.includes(kw))) {
      matchedSet.add(amenities[i]);
    }
  }
  const matched = Array.from(matchedSet);

  // Base amenity richness (up to 60) + theme match (up to 40)
  const richnessScore = Math.min(60, amenities.length * 12);
  const themeScore = themeKeywords.length > 0 ? Math.min(40, matched.length * 20) : 25;
  const score = Math.min(100, richnessScore + themeScore);

  const reason =
    matched.length > 0 && tripTheme
      ? `Includes ${matched.slice(0, 3).join(', ')} suited for your ${tripTheme} trip.`
      : `Lists ${amenities.slice(0, 3).join(', ')} from Hotelbeds data.`;

  return { score, matched, reason };
}

function scorePreferences(
  hotel: HotelAvailabilityResult,
  userPreferences?: UserPreferences | null,
  learnedPreferences?: LearnedPreferenceProfile | null
): { score: number | null; reason: string | null; isExplicitMatch: boolean } {
  const amenitiesLower = (hotel.amenities || []).map((a) => a.toLowerCase());
  const explicitLikes = Object.entries(userPreferences?.interests || {})
    .filter(([, score]) => score > 0)
    .map(([name]) => name.toLowerCase());
  const explicitDislikes = (userPreferences?.dislikedInterests || []).map((d) => d.toLowerCase());

  const suppressedSet = new Set(
    (learnedPreferences?.suppressedCategories || []).map((c) => c.toLowerCase())
  );
  const learnedLikes =
    learnedPreferences && learnedPreferences.enabled
      ? learnedPreferences.stablePositiveCategories
          .map((c) => c.toLowerCase())
          .filter((c) => !suppressedSet.has(c) && !explicitDislikes.includes(c))
      : [];
  const learnedDislikes =
    learnedPreferences && learnedPreferences.enabled
      ? learnedPreferences.stableNegativeCategories
          .map((c) => c.toLowerCase())
          .filter((c) => !suppressedSet.has(c) && !explicitLikes.includes(c))
      : [];

  if (
    explicitLikes.length === 0 &&
    explicitDislikes.length === 0 &&
    learnedLikes.length === 0 &&
    learnedDislikes.length === 0
  ) {
    return { score: null, reason: null, isExplicitMatch: false };
  }

  if (amenitiesLower.length === 0) {
    return { score: null, reason: null, isExplicitMatch: false };
  }

  let score = 60;
  const matchedExplicit: string[] = [];
  const matchedLearned: string[] = [];

  for (const like of explicitLikes) {
    const keywords = PREFERENCE_AMENITY_KEYWORDS[like] || [];
    if (keywords.length > 0 && amenitiesLower.some((a) => keywords.some((kw) => a.includes(kw)))) {
      score += 15;
      matchedExplicit.push(like);
    }
  }
  for (const dislike of explicitDislikes) {
    const keywords = PREFERENCE_AMENITY_KEYWORDS[dislike] || [];
    if (keywords.length > 0 && amenitiesLower.some((a) => keywords.some((kw) => a.includes(kw)))) {
      score -= 15;
    }
  }

  // Lower weight for stable learned signals; never overrides explicit preferences
  for (const like of learnedLikes) {
    const keywords = PREFERENCE_AMENITY_KEYWORDS[like] || [];
    if (keywords.length > 0 && amenitiesLower.some((a) => keywords.some((kw) => a.includes(kw)))) {
      score += 8;
      matchedLearned.push(like);
    }
  }
  for (const dislike of learnedDislikes) {
    const keywords = PREFERENCE_AMENITY_KEYWORDS[dislike] || [];
    if (keywords.length > 0 && amenitiesLower.some((a) => keywords.some((kw) => a.includes(kw)))) {
      score -= 8;
    }
  }

  score = Math.max(0, Math.min(100, score));

  if (matchedExplicit.length > 0) {
    return {
      score,
      reason: `Amenities align with your explicit ${matchedExplicit.slice(0, 2).join(' & ')} preference${matchedExplicit.length > 1 ? 's' : ''}.`,
      isExplicitMatch: true,
    };
  }
  if (matchedLearned.length > 0) {
    return {
      score,
      reason: `Amenities align with your stable learned ${matchedLearned.slice(0, 2).join(' & ')} pattern.`,
      isExplicitMatch: false,
    };
  }
  return { score: null, reason: null, isExplicitMatch: false };
}

/**
 * Deterministic personalized hotel recommendation engine.
 */
export function recommendHotels(ctx: HotelRecommendationContext): HotelRecommendationResult {
  const budgetContext = deriveBudgetContext(ctx);
  const targetCurrency = (ctx.targetCurrency || 'INR').trim().toUpperCase();
  const fxTables = ctx.fxTables || {};
  const centroid = getItineraryCentroid(ctx.itinerary);
  const excluded = ctx.excludedRateKeys || new Set<string>();
  const verifiedSet = ctx.verifiedRateKeys || new Set<string>();
  const verifiedByKey = ctx.verifiedRatesByKey || {};

  const rankedHotels: RankedHotelRecommendation[] = [];
  const ineligibleHotels: { hotel: HotelAvailabilityResult; reason: string }[] = [];

  for (const hotel of ctx.hotels) {
    const eligibleCandidates: HotelRateCandidate[] = [];

    for (const room of hotel.rooms || []) {
      for (const origRate of room.rates || []) {
        if (excluded.has(origRate.rateKey)) continue;
        const activeRate = verifiedByKey[origRate.rateKey] || origRate;
        if (!isRateOccupancyCompatible(activeRate, ctx.requestedRooms, ctx.requestedAdults, ctx.requestedChildren)) {
          continue;
        }
        const originalAmount = activeRate.sellingRate ?? activeRate.net;
        const originalCurrency = (activeRate.currency || hotel.currency || 'EUR').trim().toUpperCase();
        const conv = convertProviderAmount(
          originalAmount,
          originalCurrency,
          targetCurrency,
          fxTables[originalCurrency] || null
        );
        eligibleCandidates.push({
          room,
          rate: activeRate,
          originalAmount,
          originalCurrency,
          displayAmount: conv.displayAmount,
          displayCurrency: conv.displayCurrency,
          isConverted: conv.isConverted,
          rateUnavailable: conv.rateUnavailable,
        });
      }
    }

    if (eligibleCandidates.length === 0) {
      ineligibleHotels.push({
        hotel,
        reason: 'No available rooms match your requested occupancy or passed CheckRate verification.',
      });
      continue;
    }

    // Score each eligible rate candidate for this hotel and keep the best
    let bestResult: {
      candidate: HotelRateCandidate;
      score: number;
      availableWeightTotal: number;
      factorBreakdown: HotelFactorScore[];
      reasons: HotelRecommendationReason[];
      unavailableFactors: HotelScoreFactorKey[];
      missingDataWarnings: string[];
      isWithinBudget: boolean | null;
    } | null = null;

    for (const candidate of eligibleCandidates) {
      const unavailableFactors: HotelScoreFactorKey[] = [];
      const missingDataWarnings: string[] = [];
      const reasons: HotelRecommendationReason[] = [];
      const factorBreakdown: HotelFactorScore[] = [];

      // 1. Budget suitability (25)
      const budgetEval = scoreBudget(candidate, budgetContext);
      if (budgetEval.score === null) {
        unavailableFactors.push('budget');
      } else if (budgetEval.reason) {
        reasons.push({
          factor: 'budget',
          text: budgetEval.reason,
          evidenceType: 'estimated_information',
        });
      }
      factorBreakdown.push({
        factor: 'budget',
        label: 'Budget Suitability',
        weight: HOTEL_RECOMMENDATION_WEIGHTS.budget,
        score: budgetEval.score,
        available: budgetEval.score !== null,
        reason: budgetEval.reason,
      });

      // 2. Hotel quality & star rating (20)
      let qualityScore: number | null = null;
      let qualityReason: string | null = null;
      if (typeof hotel.starRating === 'number' && hotel.starRating > 0) {
        qualityScore = Math.min(100, Math.round((hotel.starRating / 5) * 100));
        qualityReason = `Rated ${hotel.starRating} stars by Hotelbeds.`;
        reasons.push({
          factor: 'quality',
          text: qualityReason,
          evidenceType: 'verified_provider_data',
        });
      } else {
        unavailableFactors.push('quality');
        missingDataWarnings.push('Official star rating not provided.');
      }
      factorBreakdown.push({
        factor: 'quality',
        label: 'Hotel Quality & Rating',
        weight: HOTEL_RECOMMENDATION_WEIGHTS.quality,
        score: qualityScore,
        available: qualityScore !== null,
        reason: qualityReason,
      });

      // 3. Location suitability (20) — ONLY when real coordinates exist on both sides
      let locationScore: number | null = null;
      let locationReason: string | null = null;
      if (
        centroid &&
        typeof hotel.latitude === 'number' &&
        typeof hotel.longitude === 'number' &&
        Number.isFinite(hotel.latitude) &&
        Number.isFinite(hotel.longitude) &&
        !(hotel.latitude === 0 && hotel.longitude === 0)
      ) {
        const km = haversineKm(hotel.latitude, hotel.longitude, centroid.lat, centroid.lng);
        locationScore = km <= 2 ? 100 : km <= 5 ? 85 : km <= 10 ? 70 : km <= 20 ? 50 : 30;
        locationReason = `Approximately ${km.toFixed(1)} km from your planned itinerary area.`;
        reasons.push({
          factor: 'location',
          text: locationReason,
          evidenceType: 'calculated_geographic_information',
        });
      } else {
        unavailableFactors.push('location');
        missingDataWarnings.push('Geographic distance unavailable (missing coordinates).');
      }
      factorBreakdown.push({
        factor: 'location',
        label: 'Location Suitability',
        weight: HOTEL_RECOMMENDATION_WEIGHTS.location,
        score: locationScore,
        available: locationScore !== null,
        reason: locationReason,
      });

      // 4. Customer preference compatibility (15)
      const prefEval = scorePreferences(hotel, ctx.userPreferences, ctx.learnedPreferences);
      if (prefEval.score === null) {
        unavailableFactors.push('preferences');
      } else if (prefEval.reason) {
        reasons.push({
          factor: 'preferences',
          text: prefEval.reason,
          evidenceType: 'user_provided_information',
        });
      }
      factorBreakdown.push({
        factor: 'preferences',
        label: 'Preference Compatibility',
        weight: HOTEL_RECOMMENDATION_WEIGHTS.preferences,
        score: prefEval.score,
        available: prefEval.score !== null,
        reason: prefEval.reason,
      });

      // 5. Amenities & theme fit (10)
      const amenityEval = scoreAmenitiesAndTheme(hotel.amenities || [], ctx.tripTheme);
      if (amenityEval.score === null) {
        unavailableFactors.push('amenities');
        missingDataWarnings.push('Amenities list not provided by Hotelbeds.');
      } else if (amenityEval.reason) {
        reasons.push({
          factor: 'amenities',
          text: amenityEval.reason,
          evidenceType: 'verified_provider_data',
        });
      }
      factorBreakdown.push({
        factor: 'amenities',
        label: 'Amenities & Theme Fit',
        weight: HOTEL_RECOMMENDATION_WEIGHTS.amenities,
        score: amenityEval.score,
        available: amenityEval.score !== null,
        reason: amenityEval.reason,
      });

      // 6. Room & board suitability (5)
      const boardEval = getBoardScore(candidate.rate);
      const roomReason = `${candidate.room.name} (${boardEval.label}) fits your party size.`;
      reasons.push({
        factor: 'roomBoard',
        text: roomReason,
        evidenceType: 'verified_provider_data',
      });
      factorBreakdown.push({
        factor: 'roomBoard',
        label: 'Room & Board Suitability',
        weight: HOTEL_RECOMMENDATION_WEIGHTS.roomBoard,
        score: boardEval.score,
        available: true,
        reason: roomReason,
      });

      // 7. Cancellation flexibility (5)
      const cancelEval = getCancellationScore(candidate.rate);
      if (cancelEval.score === null) {
        unavailableFactors.push('cancellation');
        missingDataWarnings.push('Detailed cancellation policy not provided.');
      } else if (cancelEval.reason) {
        reasons.push({
          factor: 'cancellation',
          text: cancelEval.reason,
          evidenceType: 'verified_provider_data',
        });
      }
      factorBreakdown.push({
        factor: 'cancellation',
        label: 'Cancellation Flexibility',
        weight: HOTEL_RECOMMENDATION_WEIGHTS.cancellation,
        score: cancelEval.score,
        available: cancelEval.score !== null,
        reason: cancelEval.reason,
      });

      // Renormalize score strictly across available factors only
      let weightedSum = 0;
      let availableWeightTotal = 0;
      for (const f of factorBreakdown) {
        if (f.available && f.score !== null) {
          weightedSum += f.score * f.weight;
          availableWeightTotal += f.weight;
        }
      }
      const normalizedScore =
        availableWeightTotal > 0 ? Math.round(weightedSum / availableWeightTotal) : 0;

      if (!bestResult || normalizedScore > bestResult.score) {
        bestResult = {
          candidate,
          score: normalizedScore,
          availableWeightTotal,
          factorBreakdown,
          reasons,
          unavailableFactors,
          missingDataWarnings,
          isWithinBudget: budgetEval.isWithinBudget,
        };
      }
    }

    if (bestResult) {
      rankedHotels.push({
        hotel,
        bestRoom: bestResult.candidate.room,
        bestRate: bestResult.candidate.rate,
        bestCandidate: bestResult.candidate,
        eligibleRateCandidates: eligibleCandidates,
        score: bestResult.score,
        availableWeightTotal: bestResult.availableWeightTotal,
        factorBreakdown: bestResult.factorBreakdown,
        reasons: bestResult.reasons,
        unavailableFactors: bestResult.unavailableFactors,
        missingDataWarnings: bestResult.missingDataWarnings,
        isWithinBudget: bestResult.isWithinBudget,
        isVerified: verifiedSet.has(bestResult.candidate.rate.rateKey),
      });
    }
  }

  // Deterministic ranking: highest score first, tie-break by lower price
  rankedHotels.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.bestCandidate.displayAmount - b.bestCandidate.displayAmount;
  });

  return {
    rankedHotels,
    recommendedHotel: rankedHotels[0] || null,
    ineligibleHotels,
    budgetContext,
  };
}

export function buildSelectedHotelState(
  ranked: RankedHotelRecommendation,
  source: HotelSelectionSource,
  overrideRoom?: HotelRoomOption,
  overrideRate?: HotelRateOption,
  isVerified = false
): SelectedHotelState {
  const room = overrideRoom || ranked.bestRoom;
  const rate = overrideRate || ranked.bestRate;
  return {
    hotelCode: ranked.hotel.code,
    hotelName: ranked.hotel.name,
    roomCode: room.code,
    roomName: room.name,
    rateKey: rate.rateKey,
    rate,
    originalAmount: rate.sellingRate ?? rate.net,
    originalCurrency: (rate.currency || ranked.hotel.currency || 'EUR').trim().toUpperCase(),
    isVerified,
    selectionSource: source,
    recommendationScore: ranked.score,
    reasons: ranked.reasons,
  };
}
