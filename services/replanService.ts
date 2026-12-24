/**
 * GoTrip AI — Dynamic Trip Replanning Service (Feature 2)
 *
 * Handles user-triggered itinerary replanning by:
 * 1. Collecting disruption context from the user.
 * 2. Calling the gemini-plan Edge Function with a 'replan' action.
 * 3. Returning the AI-generated replacement in a preview-safe format.
 * 4. Providing a helper to apply the replacement only after user confirmation.
 *
 * SECURITY:
 * - No Gemini API key is exposed to the browser.
 * - All AI calls go through the existing gemini-plan Edge Function.
 * - No auth tokens are sent to Gemini directly.
 */

import { AIService } from './ai/aiService';
import { AIRequestOptions } from './ai/aiTypes';
import { UserPreferences, ActivityExplanation, LearnedUserBehavior } from '../types';
import { fetchRouteData } from './geminiService';
import { buildReplanExplanation } from './explanationService';
import { optimizeDayItinerary } from './itineraryOptimizer';

// ─── Disruption Reasons ───────────────────────────────────────────────────────

export const DISRUPTION_REASONS = [
  { id: 'unavailable', label: 'Attraction unavailable' },
  { id: 'late', label: 'Running late' },
  { id: 'far', label: 'Too far' },
  { id: 'expensive', label: 'Too expensive' },
  { id: 'not_interested', label: 'Not interested' },
  { id: 'closed', label: 'Closed' },
  { id: 'weather', label: 'Weather conditions unsuitable' },
  { id: 'less_time', label: 'Less time available' },
  { id: 'other', label: 'Other' },
] as const;

export type DisruptionReasonId = typeof DISRUPTION_REASONS[number]['id'];

// ─── Activity Shape ────────────────────────────────────────────────────────────

export interface ItineraryActivity {
  time: string;
  name: string;
  description: string;
  icon: 'food' | 'activity' | 'travel';
  /** Optional fields added by replan */
  isReplanned?: boolean;
  replanReason?: string;
  latitude?: number;
  longitude?: number;
  /** Feature 3: Optional explanation for this recommendation */
  explanation?: ActivityExplanation;
  /** Feature 4: Actual execution data */
  actualExecution?: import('../types').ActivityExecution;
}

// ─── Replan Request & Result ──────────────────────────────────────────────────

export interface ReplanRequest {
  /** The activity being replaced */
  originalActivity: ItineraryActivity;
  /** Index of activity within the day */
  activityIndex: number;
  /** Day number (1-based) */
  dayNumber: number;
  /** The full day's activities for context */
  dayActivities: ItineraryActivity[];
  /** Trip destination city */
  destination: string;
  /** Trip dates string */
  dates: string;
  /** User's budget (total) */
  budget: number;
  /** Disruption reason selected by user */
  disruptionReason: DisruptionReasonId;
  /** Free-text reason for 'other' */
  disruptionNotes?: string;
  /** User preferences from Feature 1 */
  userPreferences?: UserPreferences | null;
  /** Feature 4: Aggregated learned behavior (used ONLY when isStable === true) */
  learnedBehavior?: LearnedUserBehavior | null;
  /** Stage 4: User-reported remaining time in minutes (for 'less_time' disruption) */
  remainingMinutes?: number;
  /** Trip theme */
  theme?: string;
}

export interface ReplanResult {
  replacement: ItineraryActivity;
  reason: string;
  scheduleImpact: string;
  estimatedBudgetImpact: number | null;
  travelTimeFromPrev?: string;
  travelTimeToNext?: string;
  /** Stage 4: Scheduling warnings detected by Stage 3 optimizer */
  scheduleWarnings?: string[];
  /** Feature 3: Structured explanation for this replacement */
  explanation?: ActivityExplanation;
}

// ─── OSRM Route Enrichment ────────────────────────────────────────────────────

/**
 * Tries to fetch OSRM travel times between adjacent activities.
 * Gracefully returns null on failure — replanning continues without route data.
 */
async function enrichWithOSRM(
  prevActivity: ItineraryActivity | null,
  replacementLat: number | undefined,
  replacementLng: number | undefined,
  nextActivity: ItineraryActivity | null
): Promise<{ fromPrev?: string; toNext?: string }> {
  if (!replacementLat || !replacementLng) return {};

  const result: { fromPrev?: string; toNext?: string } = {};

  // We store lat/lng on activities when available; for OSRM we need coords.
  const prevLat = (prevActivity as any)?.latitude;
  const prevLng = (prevActivity as any)?.longitude;
  const nextLat = (nextActivity as any)?.latitude;
  const nextLng = (nextActivity as any)?.longitude;

  if (prevLat && prevLng) {
    try {
      const route = await fetchRouteData(
        { lat: prevLat, lng: prevLng },
        { lat: replacementLat, lng: replacementLng }
      );
      if (route) result.fromPrev = route.durationText;
    } catch (_) { /* OSRM failure is non-fatal */ }
  }

  if (nextLat && nextLng) {
    try {
      const route = await fetchRouteData(
        { lat: replacementLat, lng: replacementLng },
        { lat: nextLat, lng: nextLng }
      );
      if (route) result.toNext = route.durationText;
    } catch (_) { /* OSRM failure is non-fatal */ }
  }

  return result;
}

// ─── Main Replan Function ─────────────────────────────────────────────────────

/**
 * Calls the gemini-plan Edge Function with action='replan'.
 * Returns a ReplanResult for preview — does NOT modify any database record.
 */
export const generateReplan = async (
  request: ReplanRequest,
  options?: AIRequestOptions
): Promise<ReplanResult> => {
  const {
    originalActivity,
    activityIndex,
    dayNumber,
    dayActivities,
    destination,
    dates,
    budget,
    disruptionReason,
    disruptionNotes,
    userPreferences,
    learnedBehavior,
    remainingMinutes,
    theme,
  } = request;

  // Build the preference context for the Edge Function
  const preferencesPayload = userPreferences
    ? {
        likes: Object.entries(userPreferences.interests || {})
          .filter(([, score]) => (score as number) > 0)
          .map(([cat]) => cat),
        dislikes: userPreferences.dislikedInterests || [],
        travelStyle: userPreferences.travelStyle || 'Balanced',
        tripPace: userPreferences.tripPace || 'Moderate',
        budgetMin: userPreferences.budgetMin,
        budgetMax: userPreferences.budgetMax,
      }
    : undefined;

  // Surrounding activities for context
  const prevActivity = activityIndex > 0 ? dayActivities[activityIndex - 1] : null;
  const nextActivity = activityIndex < dayActivities.length - 1 ? dayActivities[activityIndex + 1] : null;

  const reasonLabel =
    DISRUPTION_REASONS.find(r => r.id === disruptionReason)?.label || disruptionReason;

  let fullReason: string = reasonLabel;
  if (disruptionReason === 'weather') {
    fullReason = disruptionNotes
      ? `User-reported weather disruption (${disruptionNotes}). Prefer indoor or weather-suitable alternatives based on available activity info (no live weather data assumed).`
      : 'User-reported weather disruption. Prefer indoor or weather-suitable alternatives based on available activity info (no live weather data assumed).';
  } else if (disruptionReason === 'less_time') {
    const timeNote =
      typeof remainingMinutes === 'number' && remainingMinutes > 0
        ? `User has approximately ${remainingMinutes} minutes remaining.`
        : 'User has less time available than planned.';
    fullReason = disruptionNotes ? `${timeNote} ${disruptionNotes}` : timeNote;
  } else if (disruptionNotes) {
    fullReason = `${reasonLabel}: ${disruptionNotes}`;
  }

  // Only forward learned behavior when backed by >= 3 consistent observations
  const stableLearnedBehavior =
    learnedBehavior && learnedBehavior.isStable ? learnedBehavior : undefined;

  const result = await AIService.replanActivity({
    originalActivity,
    prevActivity,
    nextActivity,
    destination,
    dates,
    budget,
    dayNumber,
    fullReason,
    theme,
    preferences: preferencesPayload,
    learnedBehavior: stableLearnedBehavior,
  }, options);

  // Try to enrich with OSRM travel times (non-blocking)
  const osrmTimes = await enrichWithOSRM(
    prevActivity,
    result.replacement.latitude,
    result.replacement.longitude,
    nextActivity
  );

  // Check schedule integrity using Stage 3 optimizer (without mutating locked/completed stops)
  const simulatedDay = dayActivities.map((act, idx) =>
    idx === activityIndex
      ? {
          ...result.replacement,
          isReplanned: true,
          durationMinutes:
            disruptionReason === 'less_time' &&
            typeof remainingMinutes === 'number' &&
            remainingMinutes > 0
              ? Math.min(remainingMinutes, 90)
              : undefined,
        }
      : act
  );
  const optCheck = optimizeDayItinerary(simulatedDay, {
    tripPace: userPreferences?.tripPace,
  });

  // Feature 3: Build structured, grounded explanation for the replacement
  const structuredExplanation = buildReplanExplanation(
    originalActivity.name,
    result.replacement.name,
    reasonLabel,
    destination,
    theme,
    userPreferences,
    osrmTimes.fromPrev,
    osrmTimes.toNext,
    result.estimatedBudgetImpact,
    result.replacement.description,
    result.replacement.icon
  );

  // Append strictly grounded Stage 4 explanation reasons when applicable
  if (disruptionReason === 'less_time' && typeof remainingMinutes === 'number' && remainingMinutes > 0) {
    structuredExplanation.reasons.push({
      factor: 'schedule',
      label: `Targeted to fit your reported ~${remainingMinutes} min available window`,
      supported: true,
    });
  }
  if (stableLearnedBehavior) {
    structuredExplanation.reasons.push({
      factor: 'learned_behavior',
      label: `Considered your stable pacing history (${stableLearnedBehavior.observationCount} observations)`,
      supported: true,
    });
  }

  if (result.reason) {
    structuredExplanation.summary = result.reason;
  }

  const replacementWithExplanation: ItineraryActivity = {
    ...result.replacement,
    isReplanned: true,
    replanReason: reasonLabel,
    explanation: structuredExplanation,
  };

  return {
    ...result,
    replacement: replacementWithExplanation,
    travelTimeFromPrev: osrmTimes.fromPrev,
    travelTimeToNext: osrmTimes.toNext,
    scheduleWarnings: optCheck.warnings,
    explanation: structuredExplanation,
  };
};

// ─── Preference Feedback on Replan ───────────────────────────────────────────

/**
 * When a user replans with reason 'not_interested', record a dislike signal
 * back to Feature 1's preference service.
 */
export const maybeRecordReplanFeedback = async (
  userId: string,
  originalActivity: ItineraryActivity,
  disruptionReason: DisruptionReasonId
): Promise<void> => {
  if (disruptionReason !== 'not_interested') return;

  try {
    const { recordPreferenceSignal } = await import('./preferenceLearningService');
    const categoryGuess =
      originalActivity.icon === 'food'
        ? 'Food'
        : originalActivity.icon === 'travel'
        ? 'Travel'
        : 'Culture';
    // Stage 7: Record raw negative signal instead of immediately overwriting explicit preferences
    await recordPreferenceSignal({
      userId,
      category: categoryGuess,
      signalType: 'replan_not_interested',
      source: 'replan',
      activityName: originalActivity.name,
    });
  } catch (err) {
    // Non-fatal; preference learning should not block replanning
    console.warn('[replanService] Could not record preference signal:', err);
  }
};
