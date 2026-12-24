/**
 * GoTrip AI — Personalized Travel Recommendations Engine (Phase 3, Stage 2)
 *
 * Deterministically ranks real attraction candidates (from MOCK_DB and/or AI City Guide results)
 * using the existing UserPreferences model and optional Feature 4 LearnedUserBehavior.
 *
 * DESIGN RULES:
 * - Zero hardcoded destination recommendations.
 * - Reuses buildActivityExplanation() from explanationService.ts for grounded explainability.
 * - Only applies learnedBehavior when isStable === true (>= 3 consistent observations).
 * - Never invents missing prices, ratings, opening hours, or travel distances.
 */

import {
  ActivityExplanation,
  Attraction,
  GeneratedPlace,
  LearnedUserBehavior,
  TripTheme,
  UserPreferences,
} from '../types';
import { buildActivityExplanation } from './explanationService';
import type { LearnedPreferenceProfile } from './preferenceLearningService';

export interface RecommendationCandidate {
  id: string;
  name: string;
  category: string;
  description: string;
  rating?: number;
  priceValue?: number;
  approxVisitHours?: number;
  source: 'catalog' | 'ai_city_guide';
  raw: Attraction | GeneratedPlace;
}

export interface ScoreBreakdown {
  baseQuality: number;
  interestMatch: number;
  dislikePenalty: number;
  activityPreferenceMatch: number;
  travelStyleMatch: number;
  budgetFit: number;
  paceFit: number;
  learnedBehaviorAdjustment: number;
}

export interface RankedRecommendation {
  candidate: RecommendationCandidate;
  score: number;
  matchedInterests: string[];
  penalizedInterests: string[];
  scoreBreakdown: ScoreBreakdown;
  explanation: ActivityExplanation;
}

export interface RecommendationContext {
  destination: string;
  tripDays: number;
  theme?: TripTheme;
  tripBudget?: number;
  userPreferences?: UserPreferences | null;
  learnedBehavior?: LearnedUserBehavior | null;
  /** Stage 7: Safe inferred preferences (only stable non-explicit categories apply) */
  learnedPreferences?: LearnedPreferenceProfile | null;
}

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  nature: ['nature', 'park', 'garden', 'botanical', 'forest', 'mountain', 'hill', 'lake', 'waterfall', 'beach', 'trail', 'wildlife', 'scenic', 'valley'],
  adventure: ['adventure', 'trek', 'hike', 'safari', 'climb', 'dive', 'surf', 'kayak', 'rafting', 'zip', 'bungee', 'desert', 'expedition', 'extreme'],
  photography: ['photo', 'viewpoint', 'panoramic', 'scenic', 'vista', 'lookout', 'skyline', 'sunset', 'sunrise'],
  history: ['history', 'historical', 'museum', 'heritage', 'monument', 'fort', 'palace', 'castle', 'ancient', 'ruins', 'memorial', 'archaeological'],
  culture: ['culture', 'cultural', 'temple', 'church', 'mosque', 'cathedral', 'art', 'gallery', 'theatre', 'opera', 'tradition', 'local', 'bazaar'],
  food: ['food', 'restaurant', 'cafe', 'cuisine', 'culinary', 'market', 'street food', 'dining', 'tasting', 'bistro'],
  shopping: ['shopping', 'mall', 'boutique', 'market', 'souvenir', 'artisan', 'craft', 'bazaar'],
  wellness: ['wellness', 'spa', 'yoga', 'meditation', 'retreat', 'thermal', 'relax', 'relaxation', 'hot spring'],
  nightlife: ['nightlife', 'bar', 'club', 'pub', 'lounge', 'rooftop', 'cocktail'],
  architecture: ['architecture', 'tower', 'skyscraper', 'bridge', 'skyline', 'landmark', 'burj', 'palace', 'cathedral'],
  family: ['family', 'zoo', 'aquarium', 'theme park', 'park', 'museum', 'interactive', 'garden'],
  luxury: ['luxury', 'fine dining', 'yacht', 'spa', 'resort', 'exclusive', 'private'],
  budget: ['free', 'park', 'beach', 'market', 'viewpoint', 'trail', 'temple', 'street food', 'walk'],
  religious: ['temple', 'church', 'mosque', 'cathedral', 'shrine', 'spiritual', 'pilgrimage'],
};

function matchesKeywordSet(text: string, term: string): boolean {
  const normTerm = term.trim().toLowerCase();
  if (!normTerm) return false;
  if (text.includes(normTerm)) return true;

  const keywords = CATEGORY_KEYWORDS[normTerm];
  if (keywords) {
    return keywords.some((kw) => text.includes(kw));
  }
  return false;
}

function inferIcon(category: string, text: string): 'food' | 'activity' | 'travel' {
  const combined = `${category} ${text}`.toLowerCase();
  if (CATEGORY_KEYWORDS.food.some((kw) => combined.includes(kw))) return 'food';
  return 'activity';
}

export function normalizeAttractionCandidate(attr: Attraction): RecommendationCandidate {
  return {
    id: attr.id,
    name: attr.name,
    category: attr.category || 'Attraction',
    description: attr.description || '',
    rating: typeof attr.rating === 'number' ? attr.rating : undefined,
    priceValue: typeof attr.priceValue === 'number' ? attr.priceValue : undefined,
    source: 'catalog',
    raw: attr,
  };
}

export function normalizeGeneratedPlaceCandidate(
  place: GeneratedPlace,
  index: number
): RecommendationCandidate {
  const hoursParsed =
    typeof place.approx_visit_time_hours === 'number'
      ? place.approx_visit_time_hours
      : Number.parseFloat(String(place.approx_visit_time_hours || ''));

  return {
    id: place.id || `place_${index}_${place.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    name: place.name,
    category: place.category || 'Attraction',
    description: place.short_description || '',
    rating: typeof place.rating === 'number' ? place.rating : undefined,
    approxVisitHours: Number.isFinite(hoursParsed) && hoursParsed > 0 ? hoursParsed : undefined,
    source: 'ai_city_guide',
    raw: place,
  };
}

/**
 * Scores and ranks real attraction/place candidates for a destination based on:
 * - User interests & disliked interests
 * - Travel style & activity preferences
 * - Budget range (only when priceValue is actually supplied)
 * - Preferred travel pace (only when duration is actually supplied)
 * - Stable aggregated learned behavior (>= 3 observations)
 *
 * Attaches grounded ActivityExplanation to every ranked recommendation.
 */
export function rankRecommendations(
  candidates: RecommendationCandidate[],
  context: RecommendationContext
): RankedRecommendation[] {
  const prefs = context.userPreferences;
  const learned = context.learnedBehavior;

  const ranked = candidates.map((candidate): RankedRecommendation => {
    const searchText = `${candidate.name} ${candidate.category} ${candidate.description}`.toLowerCase();
    const matchedInterests: string[] = [];
    const penalizedInterests: string[] = [];

    const breakdown: ScoreBreakdown = {
      baseQuality: 0,
      interestMatch: 0,
      dislikePenalty: 0,
      activityPreferenceMatch: 0,
      travelStyleMatch: 0,
      budgetFit: 0,
      paceFit: 0,
      learnedBehaviorAdjustment: 0,
    };

    // 1. Base quality score from supplied rating only
    if (typeof candidate.rating === 'number' && Number.isFinite(candidate.rating)) {
      breakdown.baseQuality = Math.round(candidate.rating * 5);
    }

    if (prefs) {
      // 2. Positive & negative interest scores
      for (const [interest, rawScore] of Object.entries(prefs.interests || {})) {
        const numericScore = Number(rawScore) || 0;
        if (numericScore === 0) continue;
        if (matchesKeywordSet(searchText, interest)) {
          if (numericScore > 0) {
            breakdown.interestMatch += Math.min(numericScore, 5) * 8;
            matchedInterests.push(interest);
          } else {
            breakdown.dislikePenalty += Math.max(numericScore, -5) * 10;
            penalizedInterests.push(interest);
          }
        }
      }

      // 3. Explicit disliked interests (strong penalty)
      for (const disliked of prefs.dislikedInterests || []) {
        if (matchesKeywordSet(searchText, disliked)) {
          breakdown.dislikePenalty -= 35;
          if (!penalizedInterests.some((p) => p.toLowerCase() === disliked.toLowerCase())) {
            penalizedInterests.push(disliked);
          }
        }
      }

      // 4. Activity preferences
      for (const prefActivity of prefs.activityPreferences || []) {
        if (matchesKeywordSet(searchText, prefActivity)) {
          breakdown.activityPreferenceMatch += 12;
        }
      }

      // 5. Travel style alignment
      const style = (prefs.travelStyle || '').trim();
      if (style && style.toLowerCase() !== 'balanced') {
        if (matchesKeywordSet(searchText, style)) {
          breakdown.travelStyleMatch += 10;
        }
      }

      // 6. Budget fit (ONLY when candidate has an actual priceValue)
      if (typeof candidate.priceValue === 'number' && Number.isFinite(candidate.priceValue)) {
        const isBudgetStyle =
          style.toLowerCase().includes('budget') ||
          (prefs.budgetMax > 0 && prefs.budgetMax <= 25000);

        if (candidate.priceValue === 0 && isBudgetStyle) {
          breakdown.budgetFit += 10;
        } else if (
          typeof context.tripBudget === 'number' &&
          context.tripBudget > 0 &&
          context.tripDays > 0
        ) {
          const perDayBudget = context.tripBudget / context.tripDays;
          if (candidate.priceValue > perDayBudget * 0.35) {
            breakdown.budgetFit -= 12;
          }
        }
      }

      // 7. Pace alignment (ONLY when approxVisitHours is supplied)
      if (typeof candidate.approxVisitHours === 'number') {
        const pace = (prefs.tripPace || '').toLowerCase();
        if (pace.includes('relax') && candidate.approxVisitHours <= 2.5) {
          breakdown.paceFit += 6;
        } else if (pace.includes('pack') && candidate.approxVisitHours <= 2) {
          breakdown.paceFit += 4;
        }
      }
    }

    // 8. Stable learned behavior (strictly requires >= 3 observations: isStable === true)
    if (learned && learned.isStable) {
      for (const completedCat of learned.frequentlyCompletedCategories || []) {
        if (matchesKeywordSet(searchText, completedCat)) {
          breakdown.learnedBehaviorAdjustment += 10;
        }
      }
      for (const skippedCat of learned.frequentlySkippedCategories || []) {
        if (matchesKeywordSet(searchText, skippedCat)) {
          breakdown.learnedBehaviorAdjustment -= 20;
        }
      }
    }

    // 9. Stage 7 safe inferred preferences (enabled + stable + never overrides explicit preferences)
    const learnedPrefs = context.learnedPreferences;
    if (learnedPrefs && learnedPrefs.enabled) {
      for (const cat of learnedPrefs.stablePositiveCategories || []) {
        if (
          !matchedInterests.some((m) => m.toLowerCase() === cat.toLowerCase()) &&
          !penalizedInterests.some((p) => p.toLowerCase() === cat.toLowerCase()) &&
          matchesKeywordSet(searchText, cat)
        ) {
          breakdown.learnedBehaviorAdjustment += 8;
        }
      }
      for (const cat of learnedPrefs.stableNegativeCategories || []) {
        if (
          !matchedInterests.some((m) => m.toLowerCase() === cat.toLowerCase()) &&
          !penalizedInterests.some((p) => p.toLowerCase() === cat.toLowerCase()) &&
          matchesKeywordSet(searchText, cat)
        ) {
          breakdown.learnedBehaviorAdjustment -= 15;
        }
      }
    }

    const totalScore =
      breakdown.baseQuality +
      breakdown.interestMatch +
      breakdown.dislikePenalty +
      breakdown.activityPreferenceMatch +
      breakdown.travelStyleMatch +
      breakdown.budgetFit +
      breakdown.paceFit +
      breakdown.learnedBehaviorAdjustment;

    const explanation = buildActivityExplanation({
      activityName: candidate.name,
      activityDescription: candidate.description,
      activityIcon: inferIcon(candidate.category, candidate.description),
      destination: context.destination,
      theme: context.theme,
      totalDays: context.tripDays,
      userPreferences: prefs,
      fromDatabase: candidate.source === 'catalog',
    });

    return {
      candidate,
      score: totalScore,
      matchedInterests,
      penalizedInterests,
      scoreBreakdown: breakdown,
      explanation,
    };
  });

  return ranked.sort((a, b) => b.score - a.score);
}

/**
 * Selects top recommendations appropriate for trip duration & pace.
 * Avoids disliked items whenever non-disliked alternatives are available.
 */
export function selectRecommendationsForTrip(
  ranked: RankedRecommendation[],
  tripDays: number,
  tripPace?: string
): RankedRecommendation[] {
  const pace = (tripPace || 'Moderate').toLowerCase();
  const perDay = pace.includes('relax') ? 2 : pace.includes('pack') ? 4 : 3;
  const maxItems = Math.max(1, Math.max(1, tripDays) * perDay);

  const nonPenalized = ranked.filter((r) => r.scoreBreakdown.dislikePenalty >= 0);
  const pool = nonPenalized.length > 0 ? nonPenalized : ranked;
  return pool.slice(0, maxItems);
}
