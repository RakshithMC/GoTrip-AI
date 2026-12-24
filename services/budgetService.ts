/**
 * GoTrip AI — Intelligent Budget Estimation Service (Phase 3, Stage 5)
 *
 * Pure, deterministic, currency-safe budget calculation engine.
 *
 * RULES:
 * - Never mixes currencies without live conversion via currencyService.ts.
 * - Preserves original provider amounts and currencies untouched.
 * - Clearly labels provider-sourced test API prices vs estimates vs unknown/not-included.
 * - Never treats Hotelbeds CheckRate or Duffel offers as booked/purchased transactions.
 * - Never invents attraction entry fees or assumes free entry without confirmation.
 * - Excludes unconvertible categories from the converted total instead of fabricating rates.
 */

import {
  DailyItinerary,
  FlightOffer,
  HotelRateOption,
} from '../types';
import {
  ExchangeRateTable,
  convertProviderAmount,
} from './currencyService';

export type BudgetCategoryId =
  | 'flights'
  | 'accommodation'
  | 'food'
  | 'local_transport'
  | 'attractions'
  | 'activities'
  | 'miscellaneous';

export type BudgetCostStatus =
  | 'provider_test_api'
  | 'estimated'
  | 'not_included'
  | 'conversion_unavailable';

export interface BudgetCategoryItem {
  id: BudgetCategoryId;
  label: string;
  /** Converted amount in targetCurrency (null if not included or unconvertible) */
  amount: number | null;
  /** Target display/total currency */
  currency: string;
  /** Original provider amount if sourced externally */
  originalAmount: number | null;
  /** Original provider currency if different or external */
  originalCurrency: string | null;
  /** True only when live FX conversion was actually applied */
  isConverted: boolean;
  /** Data provenance */
  status: BudgetCostStatus;
  /** Short badge label */
  sourceLabel: string;
  /** Grounded explanation of how this category was computed */
  explanation: string;
}

export type BudgetHealthStatus =
  | 'within_budget'
  | 'near_limit'
  | 'over_budget'
  | 'no_budget';

export interface BudgetAlternativeSuggestion {
  categoryId: BudgetCategoryId;
  title: string;
  reason: string;
}

export interface BudgetBreakdownResult {
  categories: BudgetCategoryItem[];
  totalEstimatedCost: number;
  currency: string;
  plannedBudget: number | null;
  remainingBudget: number | null;
  utilizationPercent: number | null;
  healthStatus: BudgetHealthStatus;
  excludedCategories: BudgetCategoryItem[];
  topContributors: BudgetCategoryItem[];
  affordableAlternatives: BudgetAlternativeSuggestion[];
  hasUnconvertibleItems: boolean;
  notes: string[];
}

export interface BudgetEstimationOverrides {
  /** Total food estimate override (in targetCurrency) */
  foodTotal?: number;
  /** Total local transport estimate override (in targetCurrency) */
  transportTotal?: number;
  /** Total miscellaneous estimate override (in targetCurrency) */
  miscTotal?: number;
}

export interface SelectedHotelBudgetRate {
  hotelName: string;
  rate: HotelRateOption;
  isVerified: boolean;
}

export interface BudgetEstimationInput {
  targetCurrency: string;
  plannedBudget?: number;
  tripDays: number;
  travelers: number;
  itinerary: DailyItinerary[];
  selectedFlightOffer?: FlightOffer | null;
  selectedHotelRate?: SelectedHotelBudgetRate | null;
  /** Optional fallback hotel nightly rate from tripResult.hotel (estimated only, USD base in mockSmartPlan) */
  estimatedHotelPerNight?: { amount: number; currency: string } | null;
  /** Live FX rate tables keyed by uppercase source currency */
  fxTables: Record<string, ExchangeRateTable | null>;
  /** User-adjustable overrides (always in targetCurrency) */
  overrides?: BudgetEstimationOverrides;
}

function makeConvertedItem(params: {
  id: BudgetCategoryId;
  label: string;
  originalAmount: number;
  originalCurrency: string;
  targetCurrency: string;
  fxTables: Record<string, ExchangeRateTable | null>;
  statusIfOk: 'provider_test_api' | 'estimated';
  sourceLabel: string;
  explanation: string;
}): BudgetCategoryItem {
  const src = params.originalCurrency.trim().toUpperCase();
  const target = params.targetCurrency.trim().toUpperCase();
  const table = fxTablesLookup(params.fxTables, src);
  const conv = convertProviderAmount(params.originalAmount, src, target, table);

  if (conv.rateUnavailable) {
    return {
      id: params.id,
      label: params.label,
      amount: null,
      currency: target,
      originalAmount: params.originalAmount,
      originalCurrency: src,
      isConverted: false,
      status: 'conversion_unavailable',
      sourceLabel: `Rate unavailable (${src})`,
      explanation: `Original amount in ${src} could not be converted to ${target} because live exchange rates are unavailable; excluded from converted total.`,
    };
  }

  return {
    id: params.id,
    label: params.label,
    amount: conv.displayAmount,
    currency: target,
    originalAmount: params.originalAmount,
    originalCurrency: src,
    isConverted: conv.isConverted,
    status: params.statusIfOk,
    sourceLabel: params.sourceLabel,
    explanation: params.explanation,
  };
}

function fxTablesLookup(
  fxTables: Record<string, ExchangeRateTable | null>,
  sourceCurrency: string
): ExchangeRateTable | null {
  return fxTables[sourceCurrency.toUpperCase()] || null;
}

/**
 * Calculates a complete, currency-safe 7-category trip budget breakdown.
 */
export function calculateTripBudgetBreakdown(input: BudgetEstimationInput): BudgetBreakdownResult {
  const targetCurrency = (input.targetCurrency || 'INR').trim().toUpperCase();
  const days = Math.max(1, Math.floor(input.tripDays || 1));
  const nights = Math.max(1, days - 1);
  const travelers = Math.max(1, Math.floor(input.travelers || 1));
  const activityCount = (input.itinerary || []).reduce(
    (sum, day) => sum + (day.activities?.length || 0),
    0
  );

  const categories: BudgetCategoryItem[] = [];
  const notes: string[] = [];

  // 1. Flights (Duffel test API offer — never treated as purchased ticket)
  if (input.selectedFlightOffer && Number.isFinite(input.selectedFlightOffer.totalAmount)) {
    categories.push(
      makeConvertedItem({
        id: 'flights',
        label: 'Flights',
        originalAmount: input.selectedFlightOffer.totalAmount,
        originalCurrency: input.selectedFlightOffer.currency || 'USD',
        targetCurrency,
        fxTables: input.fxTables,
        statusIfOk: 'provider_test_api',
        sourceLabel: 'Duffel test API offer',
        explanation: `Selected Duffel test offer (${input.selectedFlightOffer.airlineName}) for ${travelers} traveler(s). Not a purchased ticket.`,
      })
    );
  } else {
    categories.push({
      id: 'flights',
      label: 'Flights',
      amount: null,
      currency: targetCurrency,
      originalAmount: null,
      originalCurrency: null,
      isConverted: false,
      status: 'not_included',
      sourceLabel: 'Not included',
      explanation: 'No Duffel flight offer is currently selected. Select an offer in Flight Summary to include it.',
    });
  }

  // 2. Accommodation (Hotelbeds total stay rate — never mistaken for nightly or booked)
  if (input.selectedHotelRate) {
    const rate = input.selectedHotelRate.rate;
    const totalStayAmount = rate.sellingRate ?? rate.net;
    categories.push(
      makeConvertedItem({
        id: 'accommodation',
        label: 'Accommodation',
        originalAmount: totalStayAmount,
        originalCurrency: rate.currency || 'EUR',
        targetCurrency,
        fxTables: input.fxTables,
        statusIfOk: 'provider_test_api',
        sourceLabel: input.selectedHotelRate.isVerified
          ? 'Hotelbeds verified test rate'
          : 'Hotelbeds test API rate',
        explanation: `Total stay price for ${input.selectedHotelRate.hotelName} (${rate.boardName}). Availability/CheckRate is NOT a completed booking.`,
      })
    );
  } else if (
    input.estimatedHotelPerNight &&
    Number.isFinite(input.estimatedHotelPerNight.amount) &&
    input.estimatedHotelPerNight.amount > 0
  ) {
    const stayEst = input.estimatedHotelPerNight.amount * nights;
    categories.push(
      makeConvertedItem({
        id: 'accommodation',
        label: 'Accommodation',
        originalAmount: stayEst,
        originalCurrency: input.estimatedHotelPerNight.currency,
        targetCurrency,
        fxTables: input.fxTables,
        statusIfOk: 'estimated',
        sourceLabel: 'Estimated',
        explanation: `Rough estimate based on ${nights} night(s) × nightly reference rate. Not a live Hotelbeds rate or booking.`,
      })
    );
  } else {
    categories.push({
      id: 'accommodation',
      label: 'Accommodation',
      amount: null,
      currency: targetCurrency,
      originalAmount: null,
      originalCurrency: null,
      isConverted: false,
      status: 'not_included',
      sourceLabel: 'Not included',
      explanation: 'No Hotelbeds rate selected yet. Select a hotel rate in Accommodation to include total stay cost.',
    });
  }

  // 3. Food (transparent, user-adjustable estimate)
  if (typeof input.overrides?.foodTotal === 'number' && input.overrides.foodTotal >= 0) {
    categories.push({
      id: 'food',
      label: 'Food',
      amount: input.overrides.foodTotal,
      currency: targetCurrency,
      originalAmount: null,
      originalCurrency: null,
      isConverted: false,
      status: 'estimated',
      sourceLabel: 'User estimate',
      explanation: `Custom user-adjusted food estimate for ${days} day(s) and ${travelers} traveler(s).`,
    });
  } else {
    categories.push({
      id: 'food',
      label: 'Food',
      amount: null,
      currency: targetCurrency,
      originalAmount: null,
      originalCurrency: null,
      isConverted: false,
      status: 'not_included',
      sourceLabel: 'Estimate needed',
      explanation: `Enter your expected food budget for ${days} day(s) × ${travelers} traveler(s) — no real-world meal price is invented.`,
    });
  }

  // 4. Local Transportation (transparent, user-adjustable estimate)
  if (typeof input.overrides?.transportTotal === 'number' && input.overrides.transportTotal >= 0) {
    categories.push({
      id: 'local_transport',
      label: 'Local Transportation',
      amount: input.overrides.transportTotal,
      currency: targetCurrency,
      originalAmount: null,
      originalCurrency: null,
      isConverted: false,
      status: 'estimated',
      sourceLabel: 'User estimate',
      explanation: `Custom user-adjusted local transport estimate covering ${days} day(s) and ${activityCount} planned activity(s).`,
    });
  } else {
    categories.push({
      id: 'local_transport',
      label: 'Local Transportation',
      amount: null,
      currency: targetCurrency,
      originalAmount: null,
      originalCurrency: null,
      isConverted: false,
      status: 'not_included',
      sourceLabel: 'Estimate needed',
      explanation: `No verified local transit fare data is loaded. Enter an optional estimate for ${days} day(s).`,
    });
  }

  // 5. Attractions (only verified fees — never invented or assumed free)
  categories.push({
    id: 'attractions',
    label: 'Attractions',
    amount: null,
    currency: targetCurrency,
    originalAmount: null,
    originalCurrency: null,
    isConverted: false,
    status: 'not_included',
    sourceLabel: 'Price not provided',
    explanation: 'Entry fees are only included when confirmed by a verified source. Unknown fees are not assumed to be zero.',
  });

  // 6. Activities (only verified prices)
  categories.push({
    id: 'activities',
    label: 'Activities',
    amount: null,
    currency: targetCurrency,
    originalAmount: null,
    originalCurrency: null,
    isConverted: false,
    status: 'not_included',
    sourceLabel: 'Price not provided',
    explanation: 'Activity prices are excluded until verified pricing data is available.',
  });

  // 7. Miscellaneous (optional user-adjustable contingency)
  if (typeof input.overrides?.miscTotal === 'number' && input.overrides.miscTotal >= 0) {
    categories.push({
      id: 'miscellaneous',
      label: 'Miscellaneous',
      amount: input.overrides.miscTotal,
      currency: targetCurrency,
      originalAmount: null,
      originalCurrency: null,
      isConverted: false,
      status: 'estimated',
      sourceLabel: 'User estimate',
      explanation: 'Custom contingency/miscellaneous buffer entered by the traveler.',
    });
  } else {
    categories.push({
      id: 'miscellaneous',
      label: 'Miscellaneous',
      amount: null,
      currency: targetCurrency,
      originalAmount: null,
      originalCurrency: null,
      isConverted: false,
      status: 'not_included',
      sourceLabel: 'Optional',
      explanation: 'Optional contingency buffer (tips, shopping, SIM, etc.). Add an amount if desired.',
    });
  }

  // Aggregate ONLY amounts verified to be in targetCurrency
  const included = categories.filter((c) => typeof c.amount === 'number' && Number.isFinite(c.amount));
  const excludedCategories = categories.filter((c) => c.status === 'conversion_unavailable');
  const totalEstimatedCost = included.reduce((sum, c) => sum + (c.amount || 0), 0);

  const hasPlannedBudget = typeof input.plannedBudget === 'number' && input.plannedBudget > 0;
  const plannedBudget = hasPlannedBudget ? input.plannedBudget! : null;
  const remainingBudget = plannedBudget !== null ? plannedBudget - totalEstimatedCost : null;
  const utilizationPercent =
    plannedBudget !== null ? Math.round((totalEstimatedCost / plannedBudget) * 100) : null;

  let healthStatus: BudgetHealthStatus = 'no_budget';
  if (utilizationPercent !== null) {
    if (utilizationPercent > 100) healthStatus = 'over_budget';
    else if (utilizationPercent >= 85) healthStatus = 'near_limit';
    else healthStatus = 'within_budget';
  }

  const topContributors = [...included]
    .filter((c) => (c.amount || 0) > 0)
    .sort((a, b) => (b.amount || 0) - (a.amount || 0))
    .slice(0, 3);

  const affordableAlternatives: BudgetAlternativeSuggestion[] = [];
  if (healthStatus === 'over_budget' || healthStatus === 'near_limit') {
    for (const top of topContributors) {
      if (top.id === 'accommodation') {
        affordableAlternatives.push({
          categoryId: 'accommodation',
          title: 'Review lower-cost hotel options',
          reason: 'Accommodation is a major contributor to the current total. Compare alternate room types or board plans in the Accommodation tab.',
        });
      } else if (top.id === 'flights') {
        affordableAlternatives.push({
          categoryId: 'flights',
          title: 'Compare alternate flights or dates',
          reason: 'Flights represent a large share of the current total. Check alternate departures, cabins, or stops in Flight Summary.',
        });
      } else if (top.id === 'food' || top.id === 'local_transport' || top.id === 'miscellaneous') {
        affordableAlternatives.push({
          categoryId: top.id,
          title: `Adjust ${top.label.toLowerCase()} estimate`,
          reason: `This category is user-estimated; revising your daily allowance can bring the plan closer to your target budget.`,
        });
      }
    }
  }

  if (excludedCategories.length > 0) {
    notes.push(
      `Excluded ${excludedCategories.map((c) => c.label).join(', ')} from the converted total because live exchange rates were unavailable.`
    );
  }
  notes.push('Test API flight/hotel rates are NOT confirmed bookings or purchases.');

  return {
    categories,
    totalEstimatedCost,
    currency: targetCurrency,
    plannedBudget,
    remainingBudget,
    utilizationPercent,
    healthStatus,
    excludedCategories,
    topContributors,
    affordableAlternatives,
    hasUnconvertibleItems: excludedCategories.length > 0,
    notes,
  };
}
