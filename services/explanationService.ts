/**
 * GoTrip AI — Explainable AI Recommendations Service (Feature 3)
 *
 * Pure utility functions for building factual, grounded explanations
 * for recommended activities, attractions, and replan replacements.
 *
 * IMPORTANT DESIGN RULES:
 * - No Gemini API calls. No network requests. No database access.
 * - Uses ONLY actually-available data passed in context.
 * - NEVER invents prices, distances, ratings, opening times, or user preferences.
 * - Every reason must be traceable to a supplied input.
 * - Returns 2–4 meaningful reasons per explanation.
 */

import {
  ExplanationReason,
  ExplanationEvidenceType,
  ActivityExplanation,
  UserPreferences,
} from '../types';
import type { BudgetBreakdownResult } from './budgetService';
import type { InferredCategoryPreference } from './preferenceLearningService';
import type { RankedHotelRecommendation } from './hotelRecommendationService';

// ─── Stage 6: Evidence Classification (No arbitrary confidence percentages) ──

export const EVIDENCE_TYPE_LABELS: Record<ExplanationEvidenceType, string> = {
  verified_provider_data: 'Verified provider data',
  database_information: 'Database information',
  calculated_geographic_information: 'Calculated geographic information',
  user_provided_information: 'User-provided information',
  estimated_information: 'Estimated information',
  unavailable_information: 'Unavailable information',
};

/**
 * Maps a reason factor to its honest evidence classification.
 */
export function classifyReasonEvidence(factor: string): ExplanationEvidenceType {
  switch (factor) {
    case 'provider_data':
    case 'verified_rate':
      return 'verified_provider_data';
    case 'route':
    case 'geographic':
      return 'calculated_geographic_information';
    case 'user_preference':
    case 'travel_style':
    case 'trip_pace':
    case 'theme':
    case 'replan_context':
    case 'learned_behavior':
    case 'weather_user_reported':
      return 'user_provided_information';
    case 'budget':
    case 'estimate':
    case 'schedule':
      return 'estimated_information';
    case 'unavailable':
      return 'unavailable_information';
    case 'destination':
    case 'category':
    case 'database':
    default:
      return 'database_information';
  }
}

// ─── Interest → Keyword Mapping ──────────────────────────────────────────────

const INTEREST_KEYWORDS: Record<string, string[]> = {
  'Nature': ['park', 'garden', 'botanical', 'nature', 'forest', 'mountain', 'lake', 'waterfall', 'beach', 'trail', 'hike', 'wildlife', 'scenic', 'sunset', 'sunrise', 'countryside', 'valley', 'serenity'],
  'History': ['museum', 'heritage', 'historical', 'monument', 'fort', 'palace', 'castle', 'ancient', 'ruins', 'memorial', 'archaeological', 'mughal'],
  'Culture': ['temple', 'church', 'mosque', 'cathedral', 'cultural', 'art', 'gallery', 'theatre', 'opera', 'dance', 'music', 'festival', 'tradition', 'local', 'bazaar', 'heritage'],
  'Food': ['restaurant', 'cafe', 'cuisine', 'food', 'lunch', 'dinner', 'breakfast', 'brunch', 'feast', 'dining', 'culinary', 'tasting', 'bistro', 'eatery', 'tavern', 'pastry', 'gastronomic'],
  'Adventure': ['safari', 'trek', 'climb', 'dive', 'surf', 'kayak', 'rafting', 'zip', 'bungee', 'adventure', 'excursion', 'expedition', 'extreme', 'desert'],
  'Shopping': ['shopping', 'mall', 'boutique', 'market', 'souvenir', 'artisan', 'craft'],
  'Wellness': ['spa', 'wellness', 'yoga', 'meditation', 'retreat', 'massage', 'thermal', 'hot spring', 'relaxation', 'oils'],
  'Nightlife': ['bar', 'club', 'nightlife', 'pub', 'lounge', 'cocktail', 'rooftop'],
  'Architecture': ['architecture', 'building', 'tower', 'skyscraper', 'bridge', 'skyline', 'design', 'burj'],
  'Photography': ['photo', 'viewpoint', 'panoramic', 'scenic', 'vista', 'lookout', 'panorama'],
  'Water Activities': ['cruise', 'boat', 'ferry', 'sail', 'dhow', 'yacht', 'aquarium', 'snorkel', 'harbour'],
  'Religious': ['temple', 'church', 'mosque', 'cathedral', 'shrine', 'pilgrimage', 'spiritual'],
};

/**
 * Check if an activity name/description matches a user interest category.
 * Returns the first matching interest name or null.
 */
function findMatchingInterest(
  activityName: string,
  activityDescription: string,
  activityIcon: string,
  likedInterests: string[]
): string | null {
  const searchText = `${activityName} ${activityDescription}`.toLowerCase();

  for (const interest of likedInterests) {
    // Check against known keywords
    const keywords = INTEREST_KEYWORDS[interest];
    if (keywords) {
      for (const kw of keywords) {
        if (searchText.includes(kw)) {
          return interest;
        }
      }
    }
    // Direct match on interest name
    if (searchText.includes(interest.toLowerCase())) {
      return interest;
    }
  }

  // Icon-based fallback
  if (activityIcon === 'food' && likedInterests.includes('Food')) return 'Food';

  return null;
}

// ─── Explanation Build Context ───────────────────────────────────────────────

export interface ExplanationBuildContext {
  activityName: string;
  activityDescription?: string;
  activityIcon: 'food' | 'activity' | 'travel';
  destination: string;
  theme?: string;
  dayNumber?: number;
  totalDays?: number;
  dayTitle?: string;
  userPreferences?: UserPreferences | null;
  /** Whether this activity was sourced from verified database */
  fromDatabase?: boolean;
  /** For replan: original activity name */
  originalActivityName?: string;
  /** For replan: disruption reason label */
  disruptionReason?: string;
  /** For replan: OSRM travel time from previous activity */
  travelTimeFromPrev?: string;
  /** For replan: OSRM travel time to next activity */
  travelTimeToNext?: string;
  /** For replan: estimated budget impact */
  estimatedBudgetImpact?: number | null;
}

// ─── Summary Builder ─────────────────────────────────────────────────────────

function buildSummary(ctx: ExplanationBuildContext, reasons: ExplanationReason[]): string {
  if (ctx.originalActivityName) {
    return `Selected as a replacement for ${ctx.originalActivityName}, based on your trip context and available alternatives in ${ctx.destination}.`;
  }

  const prefMatch = reasons.find(r => r.factor === 'user_preference');
  if (prefMatch && ctx.theme) {
    return `Recommended because it aligns with your travel preferences and fits your ${ctx.theme} trip to ${ctx.destination}.`;
  }

  if (ctx.theme) {
    return `Selected for your ${ctx.theme} trip to ${ctx.destination}, fitting the planned day's activities.`;
  }

  return `Included in your ${ctx.destination} itinerary based on the trip's planned progression.`;
}

// ─── Main Explanation Builder ────────────────────────────────────────────────

/**
 * Builds a factual, grounded explanation for a recommended activity.
 * Only includes reasons that are actually supported by supplied data.
 * Never invents prices, distances, ratings, or opening times.
 */
export function buildActivityExplanation(ctx: ExplanationBuildContext): ActivityExplanation {
  const reasons: ExplanationReason[] = [];
  const desc = ctx.activityDescription || '';

  // 1. User preference match (highest priority)
  if (ctx.userPreferences) {
    const likes = Object.entries(ctx.userPreferences.interests || {})
      .filter(([, score]) => (score as number) > 0)
      .map(([cat]) => cat);

    if (likes.length > 0) {
      const matchedInterest = findMatchingInterest(
        ctx.activityName, desc, ctx.activityIcon, likes
      );
      if (matchedInterest) {
        reasons.push({
          factor: 'user_preference',
          label: `Matches your ${matchedInterest} interest`,
          supported: true,
        });
      }
    }
  }

  // 2. Replan-specific: disruption context (high priority for replanned alternatives)
  if (ctx.originalActivityName && ctx.disruptionReason) {
    reasons.push({
      factor: 'replan_context',
      label: `Replaces ${ctx.originalActivityName} (${ctx.disruptionReason})`,
      supported: true,
    });
  }

  // 3. Replan-specific: travel time from actual OSRM route data
  if (ctx.travelTimeFromPrev) {
    reasons.push({
      factor: 'route',
      label: `Approximately ${ctx.travelTimeFromPrev} from previous activity`,
      supported: true,
    });
  } else if (ctx.travelTimeToNext) {
    reasons.push({
      factor: 'route',
      label: `Approximately ${ctx.travelTimeToNext} to next activity`,
      supported: true,
    });
  }

  // 4. Budget impact (only when actual values exist)
  if (ctx.estimatedBudgetImpact !== undefined && ctx.estimatedBudgetImpact !== null && ctx.estimatedBudgetImpact !== 0) {
    const dir = ctx.estimatedBudgetImpact > 0 ? 'slightly higher' : 'lower';
    reasons.push({
      factor: 'budget',
      label: `Estimated cost is ${dir} than original`,
      supported: true,
    });
  }

  // 5. Travel style / Trip pace match (if available and space remains)
  if (ctx.userPreferences && reasons.length < 4) {
    if (ctx.userPreferences.travelStyle && ctx.userPreferences.travelStyle !== 'Balanced') {
      reasons.push({
        factor: 'travel_style',
        label: `Suits your ${ctx.userPreferences.travelStyle} travel style`,
        supported: true,
      });
    } else if (ctx.userPreferences.tripPace && ctx.userPreferences.tripPace !== 'Moderate') {
      reasons.push({
        factor: 'trip_pace',
        label: `Paced for your ${ctx.userPreferences.tripPace.toLowerCase()} preference`,
        supported: true,
      });
    }
  }

  // 6. Theme match
  if (ctx.theme && reasons.length < 4) {
    reasons.push({
      factor: 'theme',
      label: `Fits your ${ctx.theme} trip theme`,
      supported: true,
    });
  }

  // 7. Schedule / day position
  if (ctx.dayNumber !== undefined && ctx.totalDays !== undefined && ctx.totalDays > 0 && reasons.length < 4) {
    if (ctx.dayNumber === 1) {
      reasons.push({
        factor: 'schedule',
        label: 'Selected for arrival day orientation',
        supported: true,
      });
    } else if (ctx.dayNumber === ctx.totalDays && ctx.totalDays > 1) {
      reasons.push({
        factor: 'schedule',
        label: 'Planned for your final day',
        supported: true,
      });
    } else {
      reasons.push({
        factor: 'schedule',
        label: `Fits the Day ${ctx.dayNumber} itinerary progression`,
        supported: true,
      });
    }
  }

  // 8. Activity type relevance (for food/travel — only if space remains)
  if (reasons.length < 3) {
    if (ctx.activityIcon === 'food' && ctx.destination) {
      reasons.push({
        factor: 'category',
        label: `Curated dining experience in ${ctx.destination}`,
        supported: true,
      });
    } else if (ctx.activityIcon === 'travel') {
      reasons.push({
        factor: 'category',
        label: 'Essential logistics for your trip',
        supported: true,
      });
    }
  }

  // 9. Database source verification
  if (ctx.fromDatabase && ctx.destination && reasons.length < 4) {
    reasons.push({
      factor: 'destination',
      label: `Verified ${ctx.destination} location from our database`,
      supported: true,
    });
  } else if (ctx.estimatedBudgetImpact === 0 && ctx.originalActivityName && reasons.length < 4) {
    reasons.push({
      factor: 'budget',
      label: 'No additional cost impact expected',
      supported: true,
    });
  }

  // Filter to only supported reasons and limit to 2–4
  const finalReasons = reasons.filter(r => r.supported).slice(0, 4);

  // Ensure at least one reason
  const displayReasons = finalReasons.length > 0
    ? finalReasons
    : [{
        factor: 'general',
        label: 'Selected as part of your curated itinerary',
        supported: true,
      }];

  return {
    summary: buildSummary(ctx, displayReasons),
    reasons: displayReasons,
  };
}

/**
 * Builds a structured explanation for a replan replacement activity.
 * Uses the replan context (disruption reason, user preferences, schedule, OSRM data).
 */
export function buildReplanExplanation(
  originalName: string,
  replacementName: string,
  disruptionReason: string,
  destination: string,
  theme?: string,
  userPreferences?: UserPreferences | null,
  travelTimeFromPrev?: string,
  travelTimeToNext?: string,
  estimatedBudgetImpact?: number | null,
  replacementDescription?: string,
  replacementIcon?: 'food' | 'activity' | 'travel',
): ActivityExplanation {
  return buildActivityExplanation({
    activityName: replacementName,
    activityDescription: replacementDescription || '',
    activityIcon: replacementIcon || 'activity',
    destination,
    theme,
    userPreferences,
    originalActivityName: originalName,
    disruptionReason,
    travelTimeFromPrev,
    travelTimeToNext,
    estimatedBudgetImpact,
  });
}

// ─── Stage 3: Grounded Itinerary Ordering Explanations ───────────────────────

export interface OrderingExplanationInput {
  reorderedByDistance: boolean;
  distanceSavedKm?: number;
  osrmLegCount?: number;
  breaksAdded: number;
  shiftedForOpeningHours: string[];
  preservedUserLockedCount: number;
  paceLabel: string;
  maxRecommendedActivities: number;
  actualActivityCount: number;
}

/**
 * Generates concise, strictly grounded explanations for why a day's itinerary
 * was ordered or paced a certain way. Only emits claims backed by real data.
 */
export function buildOrderingExplanations(input: OrderingExplanationInput): string[] {
  const notes: string[] = [];

  if (input.reorderedByDistance && typeof input.distanceSavedKm === 'number' && input.distanceSavedKm > 0.2) {
    notes.push(
      `Nearby attractions were grouped to reduce estimated straight-line travel by ~${input.distanceSavedKm.toFixed(1)} km.`
    );
  } else if (input.reorderedByDistance) {
    notes.push('Nearby attractions were grouped to reduce unnecessary backtracking.');
  }

  if (input.osrmLegCount && input.osrmLegCount > 0) {
    notes.push(`Travel times were enriched using OSRM routing for ${input.osrmLegCount} leg(s).`);
  }

  if (input.shiftedForOpeningHours.length > 0) {
    notes.push(
      `Adjusted timing to respect verified opening hours for: ${input.shiftedForOpeningHours.join(', ')}.`
    );
  }

  if (input.breaksAdded > 0) {
    notes.push(`Scheduled ${input.breaksAdded} rest break buffer(s) aligned with your ${input.paceLabel} pace.`);
  }

  if (input.preservedUserLockedCount > 0) {
    notes.push(`Preserved ${input.preservedUserLockedCount} manually selected or replanned activity(s).`);
  }

  if (input.actualActivityCount > input.maxRecommendedActivities) {
    notes.push(
      `Contains ${input.actualActivityCount} activities (above the ${input.paceLabel} guideline of ${input.maxRecommendedActivities}).`
    );
  }

  return notes;
}

/**
 * Stage 6: Structured Explanation object for why a day's itinerary was ordered/paced a certain way.
 */
export function buildOrderingExplanationCard(
  input: OrderingExplanationInput
): ActivityExplanation {
  const reasons: ExplanationReason[] = [];

  if (input.reorderedByDistance) {
    reasons.push({
      factor: 'geographic',
      label:
        typeof input.distanceSavedKm === 'number' && input.distanceSavedKm > 0.2
          ? `Consecutive stops were grouped geographically to reduce straight-line travel by ~${input.distanceSavedKm.toFixed(1)} km.`
          : 'Nearby attractions were scheduled consecutively to reduce unnecessary backtracking.',
      supported: true,
      evidenceType: 'calculated_geographic_information',
    });
  }

  if (input.osrmLegCount && input.osrmLegCount > 0) {
    reasons.push({
      factor: 'route',
      label: `Driving travel times were enriched via OSRM routing for ${input.osrmLegCount} leg(s).`,
      supported: true,
      evidenceType: 'calculated_geographic_information',
    });
  }

  if (input.shiftedForOpeningHours.length > 0) {
    reasons.push({
      factor: 'database',
      label: `Adjusted timings to respect verified opening hours for: ${input.shiftedForOpeningHours.join(', ')}.`,
      supported: true,
      evidenceType: 'database_information',
    });
  }

  if (input.breaksAdded > 0) {
    reasons.push({
      factor: 'schedule',
      label: `Scheduled ${input.breaksAdded} rest break buffer(s) for your ${input.paceLabel} travel pace.`,
      supported: true,
      evidenceType: 'estimated_information',
    });
  }

  if (input.preservedUserLockedCount > 0) {
    reasons.push({
      factor: 'user_preference',
      label: `Preserved ${input.preservedUserLockedCount} manually pinned, executed, or replanned activity(s).`,
      supported: true,
      evidenceType: 'user_provided_information',
    });
  }

  if (reasons.length === 0) {
    reasons.push({
      factor: 'unavailable',
      label: 'Geographic coordinates and verified opening hours were unavailable; existing order was preserved.',
      supported: false,
      evidenceType: 'unavailable_information',
    });
  }

  return {
    summary: input.reorderedByDistance
      ? `Itinerary order was optimized using available geographic data while respecting your ${input.paceLabel} pace.`
      : `Existing activity order was preserved and checked against your ${input.paceLabel} pace guidelines.`,
    reasons,
  };
}

/**
 * Stage 6: Strictly grounded explanation for trip budget calculations & affordable alternatives.
 * Uses ONLY actual calculated values from BudgetBreakdownResult (never fabricates savings).
 */
export function buildBudgetExplanation(
  breakdown: BudgetBreakdownResult
): ActivityExplanation {
  const reasons: ExplanationReason[] = [];

  if (breakdown.plannedBudget !== null && breakdown.remainingBudget !== null) {
    if (breakdown.healthStatus === 'over_budget') {
      reasons.push({
        factor: 'budget',
        label: `Estimated total exceeds your planned budget by ${Math.abs(breakdown.remainingBudget).toFixed(0)} ${breakdown.currency} (${breakdown.utilizationPercent}% utilized).`,
        supported: true,
        evidenceType: 'estimated_information',
      });
    } else if (breakdown.healthStatus === 'near_limit') {
      reasons.push({
        factor: 'budget',
        label: `Estimated total is at ${breakdown.utilizationPercent}% of your planned budget.`,
        supported: true,
        evidenceType: 'estimated_information',
      });
    } else {
      reasons.push({
        factor: 'budget',
        label: `Estimated total is within your planned budget (${breakdown.utilizationPercent}% utilized).`,
        supported: true,
        evidenceType: 'estimated_information',
      });
    }
  } else {
    reasons.push({
      factor: 'unavailable',
      label: 'No planned trip budget was provided, so utilization status could not be calculated.',
      supported: false,
      evidenceType: 'unavailable_information',
    });
  }

  if (breakdown.topContributors.length > 0) {
    const top = breakdown.topContributors[0];
    reasons.push({
      factor: top.status === 'provider_test_api' ? 'provider_data' : 'estimate',
      label: `${top.label} is the largest contributor (${(top.amount || 0).toFixed(0)} ${breakdown.currency}, ${top.sourceLabel}).`,
      supported: true,
      evidenceType:
        top.status === 'provider_test_api' ? 'verified_provider_data' : 'estimated_information',
    });
  }

  const missingCategories = breakdown.categories.filter((c) => c.status === 'not_included');
  if (missingCategories.length > 0) {
    reasons.push({
      factor: 'unavailable',
      label: `Excluded because no verified price is available: ${missingCategories.map((c) => c.label).join(', ')}.`,
      supported: false,
      evidenceType: 'unavailable_information',
    });
  }

  if (breakdown.hasUnconvertibleItems) {
    reasons.push({
      factor: 'unavailable',
      label: `Excluded unconvertible provider amounts: ${breakdown.excludedCategories.map((c) => c.label).join(', ')}.`,
      supported: false,
      evidenceType: 'unavailable_information',
    });
  }

  for (const alt of breakdown.affordableAlternatives.slice(0, 2)) {
    reasons.push({
      factor: 'budget',
      label: `${alt.title}: ${alt.reason}`,
      supported: true,
      evidenceType: 'estimated_information',
    });
  }

  const summary =
    breakdown.healthStatus === 'over_budget'
      ? `Your estimated total exceeds your planned budget${breakdown.topContributors[0] ? `, led by ${breakdown.topContributors[0].label.toLowerCase()}` : ''}.`
      : breakdown.healthStatus === 'near_limit'
      ? 'Your estimated trip cost is close to your planned budget limit.'
      : breakdown.healthStatus === 'within_budget'
      ? 'Your estimated trip cost is currently within your planned budget.'
      : 'Budget breakdown reflects only currently available provider test prices and user-entered estimates.';

  return { summary, reasons };
}

/**
 * Stage 7: Strictly grounded explanation for an inferred preference learned from repeated signals.
 * Never invents observations or reports arbitrary AI confidence percentages.
 */
export function buildLearnedPreferenceExplanation(
  item: InferredCategoryPreference
): ActivityExplanation {
  const reasons: ExplanationReason[] = [
    {
      factor: 'learned_behavior',
      label: item.evidenceSummary,
      supported: item.isStable,
      evidenceType: item.isStable ? 'user_provided_information' : 'unavailable_information',
    },
  ];

  if (item.lastObservedAt) {
    reasons.push({
      factor: 'database',
      label: `Most recent observation recorded on ${new Date(item.lastObservedAt).toLocaleDateString()}.`,
      supported: true,
      evidenceType: 'database_information',
    });
  }

  return {
    summary: item.isStable
      ? `Inferred ${item.inferredPreference} preference for ${item.category} based on repeated observations.`
      : `${item.category} does not yet have enough consistent observations to be treated as a stable preference.`,
    reasons,
  };
}

/**
 * Grounded explanation for why GoTrip AI recommended a specific Hotelbeds hotel.
 * Uses strictly verified/calculated/user/unavailable evidence types — never fabricates facts.
 */
export function buildHotelRecommendationExplanation(
  ranked: RankedHotelRecommendation,
  isVerified: boolean
): ActivityExplanation {
  const reasons: ExplanationReason[] = ranked.reasons.map((r) => ({
    factor:
      r.factor === 'budget'
        ? 'budget'
        : r.factor === 'location'
        ? 'route'
        : r.factor === 'preferences'
        ? 'user_preference'
        : r.factor === 'amenities'
        ? 'theme'
        : 'database',
    label: r.text,
    supported: true,
    evidenceType: r.evidenceType,
  }));

  reasons.push({
    factor: 'database',
    label: isVerified
      ? 'Selected rate has been verified live via Hotelbeds CheckRate (not a confirmed booking).'
      : 'Selected rate has not yet been verified via CheckRate.',
    supported: isVerified,
    evidenceType: isVerified ? 'verified_provider_data' : 'unavailable_information',
  });

  for (const warning of ranked.missingDataWarnings.slice(0, 2)) {
    reasons.push({
      factor: 'database',
      label: warning,
      supported: false,
      evidenceType: 'unavailable_information',
    });
  }

  return {
    summary: `${ranked.hotel.name} scored ${ranked.score}/100 across available preference, budget, quality, and room-suitability factors.`,
    reasons,
  };
}
