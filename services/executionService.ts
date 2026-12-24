/**
 * GoTrip AI — Planned vs Actual Trip Learning Service (Feature 4)
 *
 * Implements practical, grounded execution tracking and behavioural learning:
 * - Parsing and comparison of planned time vs actual time.
 * - Delay and duration calculations.
 * - Calculation of trip and daily execution summaries.
 * - Multi-observation behavioural pattern aggregation with minimum observation rule (>=3).
 * - Integration with Feature 1 (preference learning updates) and Supabase persistence.
 *
 * DESIGN CONSTRAINTS:
 * - Never overwrites plannedStart/plannedEnd/plannedTime.
 * - Never invents data or assumes 0 min duration for skipped stops.
 * - Strict multi-user isolation by user_id and trip ownership.
 * - Fully compatible with Feature 1, Feature 2, Feature 3.
 */

import {
  DailyItinerary,
  DreamTripResult,
  ActivityExecution,
  ActivityExecutionStatus,
  TripExecutionSummary,
  DayExecutionSummary,
  LearnedUserBehavior,
} from '../types';
import { updateItineraryInDatabase } from './tripService';
import { recordPreferenceSignal } from './preferenceLearningService';

// ─── Time Parsing & Comparison Utilities ─────────────────────────────────────

/**
 * Parses a standard time string (e.g. "09:00 AM", "9:30", "14:15", "10:00 PM")
 * into total minutes from midnight (0 to 1439).
 * Returns null if unparseable.
 */
export function parseTimeToMinutes(timeStr: string): number | null {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim().toUpperCase();

  // Handle "HH:MM AM/PM" or "HH:MM"
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?:\s*([AP]M))?/);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridiem = match[3];

  if (isNaN(hours) || isNaN(minutes) || minutes < 0 || minutes > 59) return null;

  if (meridiem === 'PM' && hours < 12) {
    hours += 12;
  } else if (meridiem === 'AM' && hours === 12) {
    hours = 0;
  }

  return hours * 60 + minutes;
}

/**
 * Formats minutes from midnight into "HH:MM AM/PM".
 */
export function formatMinutesToTime(totalMinutes: number): string {
  const norm = ((totalMinutes % 1440) + 1440) % 1440;
  let hours = Math.floor(norm / 60);
  const minutes = norm % 60;
  const meridiem = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')} ${meridiem}`;
}

/**
 * Formats current local time as "HH:MM AM/PM".
 */
export function getCurrentFormattedTime(): string {
  const now = new Date();
  let hours = now.getHours();
  const minutes = now.getMinutes();
  const meridiem = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')} ${meridiem}`;
}

/**
 * Estimates planned duration in minutes.
 * If plannedTime contains a range (e.g. "09:00 AM - 10:30 AM"), parses exact range.
 * Defaults to 90 minutes if single timestamp.
 */
export function getPlannedDurationMinutes(plannedTime: string): { startMinutes: number | null; durationMinutes: number } {
  if (!plannedTime) return { startMinutes: null, durationMinutes: 90 };

  const parts = plannedTime.split(/[-–—]/);
  if (parts.length >= 2) {
    const s = parseTimeToMinutes(parts[0]);
    const e = parseTimeToMinutes(parts[1]);
    if (s !== null && e !== null) {
      let diff = e - s;
      if (diff < 0) diff += 1440; // overnight wrap
      return { startMinutes: s, durationMinutes: diff > 0 ? diff : 90 };
    }
  }

  const s = parseTimeToMinutes(plannedTime);
  return { startMinutes: s, durationMinutes: 90 };
}

/**
 * Computes execution metrics given planned and actual times.
 */
export function computeExecutionDifferences(params: {
  plannedTime: string;
  actualStatus: ActivityExecutionStatus;
  actualStartTime?: string;
  actualEndTime?: string;
}): {
  actualDurationMinutes?: number;
  delayMinutes?: number;
  durationDifferenceMinutes?: number;
} {
  const { plannedTime, actualStatus, actualStartTime, actualEndTime } = params;

  if (actualStatus === 'skipped' || actualStatus === 'not_visited') {
    return {};
  }

  const planned = getPlannedDurationMinutes(plannedTime);
  const actualStartMin = actualStartTime ? parseTimeToMinutes(actualStartTime) : null;
  const actualEndMin = actualEndTime ? parseTimeToMinutes(actualEndTime) : null;

  let delayMinutes: number | undefined;
  if (planned.startMinutes !== null && actualStartMin !== null) {
    let diff = actualStartMin - planned.startMinutes;
    // handle small midnight wrap if within reasonable bounds
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
    delayMinutes = diff;
  }

  let actualDurationMinutes: number | undefined;
  let durationDifferenceMinutes: number | undefined;

  if (actualStartMin !== null && actualEndMin !== null) {
    let dur = actualEndMin - actualStartMin;
    if (dur < 0) dur += 1440;
    actualDurationMinutes = dur;
    durationDifferenceMinutes = dur - planned.durationMinutes;
  }

  return {
    actualDurationMinutes,
    delayMinutes,
    durationDifferenceMinutes,
  };
}

// ─── Summary Calculations ───────────────────────────────────────────────────

export function calculateTripExecutionSummary(itinerary: DailyItinerary[]): TripExecutionSummary {
  let activitiesPlanned = 0;
  let activitiesCompleted = 0;
  let activitiesSkipped = 0;
  let onTimeActivitiesCount = 0;

  const delayValues: number[] = [];
  const extraDurationValues: number[] = [];

  const daySummaries: DayExecutionSummary[] = [];

  for (const day of itinerary || []) {
    let dayPlanned = 0;
    let dayCompleted = 0;
    let daySkipped = 0;
    const dayDelays: number[] = [];
    const dayExtras: number[] = [];

    for (const act of day.activities || []) {
      dayPlanned++;
      activitiesPlanned++;

      const exec = act.actualExecution;
      if (!exec) continue;

      if (exec.status === 'completed' || exec.status === 'started_late' || exec.status === 'finished_early') {
        dayCompleted++;
        activitiesCompleted++;

        if (exec.delayMinutes !== undefined && exec.delayMinutes !== null) {
          delayValues.push(exec.delayMinutes);
          dayDelays.push(exec.delayMinutes);
          if (Math.abs(exec.delayMinutes) <= 15) {
            onTimeActivitiesCount++;
          }
        }

        if (exec.durationDifferenceMinutes !== undefined && exec.durationDifferenceMinutes !== null) {
          extraDurationValues.push(exec.durationDifferenceMinutes);
          dayExtras.push(exec.durationDifferenceMinutes);
        }
      } else if (exec.status === 'skipped' || exec.status === 'not_visited') {
        daySkipped++;
        activitiesSkipped++;
      }
    }

    const avgDayDelay = dayDelays.length > 0 ? Math.round(dayDelays.reduce((a, b) => a + b, 0) / dayDelays.length) : 0;
    const avgDayExtra = dayExtras.length > 0 ? Math.round(dayExtras.reduce((a, b) => a + b, 0) / dayExtras.length) : 0;

    daySummaries.push({
      dayNumber: day.day,
      plannedCount: dayPlanned,
      completedCount: dayCompleted,
      skippedCount: daySkipped,
      averageDelayMinutes: avgDayDelay,
      averageExtraMinutes: avgDayExtra,
    });
  }

  const averageStartDelayMinutes = delayValues.length > 0
    ? Math.round(delayValues.reduce((a, b) => a + b, 0) / delayValues.length)
    : 0;

  const averageExtraActivityMinutes = extraDurationValues.length > 0
    ? Math.round(extraDurationValues.reduce((a, b) => a + b, 0) / extraDurationValues.length)
    : 0;

  return {
    activitiesPlanned,
    activitiesCompleted,
    activitiesSkipped,
    averageStartDelayMinutes,
    averageExtraActivityMinutes,
    onTimeActivitiesCount,
    daySummaries,
  };
}

// ─── Behaviour Aggregation & Minimum Observation Rule (>= 3) ──────────────────

const MIN_OBSERVATIONS_FOR_STABLE_PATTERN = 3;

/**
 * Derives category for an activity using icon and name keywords.
 */
function inferCategory(act: { name: string; description?: string; icon?: string }): string {
  if (act.icon === 'food') return 'Food';
  if (act.icon === 'travel') return 'Transport';
  const text = `${act.name} ${act.description || ''}`.toLowerCase();
  if (text.includes('museum') || text.includes('art') || text.includes('gallery') || text.includes('louvre') || text.includes('palace')) return 'Museums';
  if (text.includes('park') || text.includes('garden') || text.includes('nature') || text.includes('beach') || text.includes('lake')) return 'Nature';
  if (text.includes('shop') || text.includes('mall') || text.includes('market') || text.includes('souk')) return 'Shopping';
  if (text.includes('temple') || text.includes('church') || text.includes('mosque') || text.includes('historic')) return 'History';
  if (text.includes('safari') || text.includes('climb') || text.includes('cruise') || text.includes('adventure')) return 'Adventure';
  return 'Attractions';
}

/**
 * Aggregates all recorded actual execution records across user trips into
 * a grounded behavioural pattern profile.
 */
export function aggregateUserBehavior(trips: DreamTripResult[]): LearnedUserBehavior {
  let observationCount = 0;
  const startDelays: number[] = [];
  const categoryExtras: Record<string, number[]> = {};
  const categoryStatusCounts: Record<string, { completed: number; skipped: number }> = {};

  for (const trip of trips || []) {
    for (const day of trip.itinerary || []) {
      for (const act of day.activities || []) {
        const exec = act.actualExecution;
        if (!exec) continue;

        observationCount++;
        const cat = inferCategory(act);

        if (!categoryStatusCounts[cat]) {
          categoryStatusCounts[cat] = { completed: 0, skipped: 0 };
        }

        if (exec.status === 'completed' || exec.status === 'started_late' || exec.status === 'finished_early') {
          categoryStatusCounts[cat].completed++;
          if (exec.delayMinutes !== undefined && exec.delayMinutes !== null) {
            startDelays.push(exec.delayMinutes);
          }
          if (exec.durationDifferenceMinutes !== undefined && exec.durationDifferenceMinutes !== null) {
            if (!categoryExtras[cat]) categoryExtras[cat] = [];
            categoryExtras[cat].push(exec.durationDifferenceMinutes);
          }
        } else if (exec.status === 'skipped' || exec.status === 'not_visited') {
          categoryStatusCounts[cat].skipped++;
        }
      }
    }
  }

  const isStable = observationCount >= MIN_OBSERVATIONS_FOR_STABLE_PATTERN;

  const typicalStartDelayMinutes = startDelays.length > 0
    ? Math.round(startDelays.reduce((a, b) => a + b, 0) / startDelays.length)
    : undefined;

  const categoryDurationDeltas: Record<string, number> = {};
  for (const [cat, diffs] of Object.entries(categoryExtras)) {
    if (diffs.length >= 2) {
      categoryDurationDeltas[cat] = Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length);
    }
  }

  const frequentlySkippedCategories: string[] = [];
  const frequentlyCompletedCategories: string[] = [];

  for (const [cat, counts] of Object.entries(categoryStatusCounts)) {
    if (counts.skipped >= 3 && counts.skipped > counts.completed) {
      frequentlySkippedCategories.push(cat);
    } else if (counts.completed >= 3 && counts.completed >= counts.skipped * 2) {
      frequentlyCompletedCategories.push(cat);
    }
  }

  // Build grounded, non-overpromising summary text
  let summaryText = '';
  if (!isStable) {
    summaryText = `Early observation (${observationCount} activity recorded). More trip activity will unlock personalized travel pacing.`;
  } else {
    const points: string[] = [];
    if (typicalStartDelayMinutes !== undefined && Math.abs(typicalStartDelayMinutes) >= 10) {
      points.push(`Average start difference: ${typicalStartDelayMinutes > 0 ? '+' : ''}${typicalStartDelayMinutes} min`);
    }
    for (const [cat, delta] of Object.entries(categoryDurationDeltas)) {
      if (Math.abs(delta) >= 15) {
        points.push(`${cat}: typically ~${Math.abs(delta)} min ${delta > 0 ? 'longer' : 'shorter'} than planned`);
      }
    }
    if (frequentlySkippedCategories.length > 0) {
      points.push(`Frequently skipped: ${frequentlySkippedCategories.join(', ')}`);
    }
    if (frequentlyCompletedCategories.length > 0) {
      points.push(`Consistently completed: ${frequentlyCompletedCategories.join(', ')}`);
    }
    summaryText = points.length > 0
      ? `Based on your previous trips: ${points.join(' • ')}.`
      : `Based on your previous trips: activities are generally executed close to planned schedule.`;
  }

  return {
    observationCount,
    isStable,
    typicalStartDelayMinutes,
    frequentlySkippedCategories,
    frequentlyCompletedCategories,
    categoryDurationDeltas,
    summaryText,
  };
}

// ─── Recording Actual Execution & Feature 1 Integration ───────────────────────

export async function recordActivityExecution(params: {
  userId: string;
  trip: DreamTripResult;
  dayNumber: number;
  activityIndex: number;
  execution: ActivityExecution;
}): Promise<{ success: boolean; updatedTrip: DreamTripResult; error?: string }> {
  const { userId, trip, dayNumber, activityIndex, execution } = params;

  if (!userId) {
    return { success: false, updatedTrip: trip, error: 'User is not authenticated' };
  }

  try {
    const dayIndex = trip.itinerary.findIndex(d => d.day === dayNumber);
    if (dayIndex === -1) {
      return { success: false, updatedTrip: trip, error: `Day ${dayNumber} not found in trip` };
    }

    const targetDay = trip.itinerary[dayIndex];
    if (!targetDay.activities || !targetDay.activities[activityIndex]) {
      return { success: false, updatedTrip: trip, error: `Activity index ${activityIndex} not found in Day ${dayNumber}` };
    }

    const currentActivity = targetDay.activities[activityIndex];

    // Preserve planned fields; attach actual execution
    const updatedActivity = {
      ...currentActivity,
      actualExecution: execution,
    };

    const updatedActivities = targetDay.activities.map((act, idx) =>
      idx === activityIndex ? updatedActivity : act
    );

    const updatedItinerary = trip.itinerary.map((day, idx) =>
      idx === dayIndex ? { ...day, activities: updatedActivities } : day
    );

    const updatedTrip: DreamTripResult = {
      ...trip,
      itinerary: updatedItinerary,
    };

    // 1. Persist to Supabase trip_itineraries for this day
    if (trip.id) {
      const dbRes = await updateItineraryInDatabase(userId, trip.id, dayNumber, updatedActivities);
      if (!dbRes.success) {
        return { success: false, updatedTrip: trip, error: dbRes.error || 'Failed to save actual activity data.' };
      }
    }

    // 2. Stage 7 Safe Learning Integration: Record raw observation signals
    // (Never immediately mutates explicit user_preferences; >= 3 consistent signals required.)
    const cat = inferCategory(currentActivity);
    if (execution.status === 'completed' || execution.status === 'started_late' || execution.status === 'finished_early') {
      recordPreferenceSignal({
        userId,
        category: cat,
        signalType: execution.status,
        source: 'execution_feedback',
        tripId: trip.id || null,
        activityName: currentActivity.name,
      }).catch(() => {});
    } else if (execution.status === 'skipped') {
      // Skipped is recorded neutrally — NEVER automatically treated as a dislike
      recordPreferenceSignal({
        userId,
        category: cat,
        signalType: 'skipped',
        source: 'execution_feedback',
        tripId: trip.id || null,
        activityName: currentActivity.name,
      }).catch(() => {});
    }

    if (typeof execution.durationDifferenceMinutes === 'number') {
      if (execution.durationDifferenceMinutes >= 15) {
        recordPreferenceSignal({
          userId,
          category: cat,
          signalType: 'duration_longer',
          source: 'execution_feedback',
          tripId: trip.id || null,
          activityName: currentActivity.name,
          metadata: { deltaMinutes: execution.durationDifferenceMinutes },
        }).catch(() => {});
      } else if (execution.durationDifferenceMinutes <= -15) {
        recordPreferenceSignal({
          userId,
          category: cat,
          signalType: 'duration_shorter',
          source: 'execution_feedback',
          tripId: trip.id || null,
          activityName: currentActivity.name,
          metadata: { deltaMinutes: execution.durationDifferenceMinutes },
        }).catch(() => {});
      }
    }

    if (execution.userRating && execution.userRating >= 4) {
      recordPreferenceSignal({
        userId,
        category: cat,
        signalType: 'like',
        source: 'execution_feedback',
        tripId: trip.id || null,
        activityName: currentActivity.name,
        metadata: { rating: execution.userRating },
      }).catch(() => {});
    } else if (execution.userRating && execution.userRating <= 2) {
      recordPreferenceSignal({
        userId,
        category: cat,
        signalType: 'dislike',
        source: 'execution_feedback',
        tripId: trip.id || null,
        activityName: currentActivity.name,
        metadata: { rating: execution.userRating },
      }).catch(() => {});
    }

    return { success: true, updatedTrip };
  } catch (err: any) {
    console.error('[executionService] Error recording activity execution:', err);
    return { success: false, updatedTrip: trip, error: err?.message || 'Unable to save trip feedback. Please try again.' };
  }
}
