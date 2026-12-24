/**
 * GoTrip AI — Post-Trip Learning Analytics Service (Stage 3)
 *
 * Pure, deterministic analytics derived strictly from actual recorded trip data
 * and execution feedback. Zero fabricated statistics or AI-invented numbers.
 *
 * STRICT RULES:
 * - Never treats missing execution records as skipped activities.
 * - Never treats estimated budgets or test API offers as actual spending.
 * - Never assigns a travel pace classification without sufficient evidence (>= 3 recorded stops).
 */

import { DreamTripResult } from '../types';

export type TravelPaceLabel =
  | 'Relaxed Traveler'
  | 'Balanced Traveler'
  | 'Fast-Paced Traveler'
  | 'Insufficient Data';

export type InsightCategory =
  | 'Travel Behavior'
  | 'Itinerary Efficiency'
  | 'Budget Behavior'
  | 'Destination Preferences'
  | 'Activity Preferences';

export interface PostTripInsight {
  id: string;
  category: InsightCategory;
  title: string;
  description: string;
  evidenceText: string;
  supported: boolean;
}

export interface CategoryExecutionMetric {
  category: string;
  completed: number;
  skipped: number;
  recorded: number;
}

export interface PostTripAnalyticsSummary {
  totalTrips: number;
  uniqueDestinations: number;
  totalTravelDays: number;
  activitiesPlanned: number;
  activitiesWithExecution: number;
  activitiesCompleted: number;
  activitiesSkipped: number;
  completedOnTime: number;
  startedLate: number;
  finishedEarly: number;
  tookLongerThanPlanned: number;
  /** Percentages calculated strictly over activities WITH execution records (null if 0 recorded) */
  completionRatePercent: number | null;
  skippedRatePercent: number | null;
  avgCompletedPerDay: number | null;
  travelPace: TravelPaceLabel;
  travelPaceExplanation: string;
  /** Estimated trip total across saved trips (explicitly labeled estimated — NOT actual spend) */
  totalEstimatedBudget: number;
  /** Actual recorded expenditure (null when no actual spend records exist in current schema) */
  totalActualExpenditure: number | null;
  topDestinations: Array<{ destination: string; tripCount: number }>;
  categoryMetrics: CategoryExecutionMetric[];
  insights: PostTripInsight[];
}

function inferActivityIconLabel(icon?: string): string {
  if (icon === 'food') return 'Food & Dining';
  if (icon === 'travel') return 'Transit & Travel';
  return 'Attractions & Activities';
}

export function computePostTripAnalytics(trips: DreamTripResult[]): PostTripAnalyticsSummary {
  const safeTrips = Array.isArray(trips) ? trips : [];
  const destCounts = new Map<string, number>();
  const categoryMap = new Map<string, { completed: number; skipped: number; recorded: number }>();

  let totalTravelDays = 0;
  let activitiesPlanned = 0;
  let activitiesWithExecution = 0;
  let activitiesCompleted = 0;
  let activitiesSkipped = 0;
  let completedOnTime = 0;
  let startedLate = 0;
  let finishedEarly = 0;
  let tookLongerThanPlanned = 0;
  let totalEstimatedBudget = 0;
  let daysWithRecordedExecution = 0;

  for (const trip of safeTrips) {
    const dest = (trip.destination || '').trim();
    if (dest) {
      destCounts.set(dest, (destCounts.get(dest) || 0) + 1);
    }
    if (typeof trip.totalEstimatedCost === 'number' && Number.isFinite(trip.totalEstimatedCost)) {
      totalEstimatedBudget += trip.totalEstimatedCost;
    }

    for (const day of trip.itinerary || []) {
      totalTravelDays += 1;
      let dayHadExecution = false;

      for (const act of day.activities || []) {
        activitiesPlanned += 1;
        const exec = act.actualExecution;
        if (!exec) continue;

        dayHadExecution = true;
        activitiesWithExecution += 1;

        const cat = inferActivityIconLabel(act.icon);
        if (!categoryMap.has(cat)) {
          categoryMap.set(cat, { completed: 0, skipped: 0, recorded: 0 });
        }
        const catBucket = categoryMap.get(cat)!;
        catBucket.recorded += 1;

        if (exec.status === 'completed' || exec.status === 'started_late' || exec.status === 'finished_early') {
          activitiesCompleted += 1;
          catBucket.completed += 1;
        } else if (exec.status === 'skipped' || exec.status === 'not_visited') {
          activitiesSkipped += 1;
          catBucket.skipped += 1;
        }

        if (exec.status === 'started_late' || (typeof exec.delayMinutes === 'number' && exec.delayMinutes > 10)) {
          startedLate += 1;
        } else if (exec.status === 'completed' || exec.status === 'finished_early') {
          completedOnTime += 1;
        }

        if (exec.status === 'finished_early') {
          finishedEarly += 1;
        }
        if (typeof exec.durationDifferenceMinutes === 'number' && exec.durationDifferenceMinutes > 15) {
          tookLongerThanPlanned += 1;
        }
      }

      if (dayHadExecution) {
        daysWithRecordedExecution += 1;
      }
    }
  }

  const completionRatePercent =
    activitiesWithExecution > 0
      ? Math.round((activitiesCompleted / activitiesWithExecution) * 100)
      : null;

  const skippedRatePercent =
    activitiesWithExecution > 0
      ? Math.round((activitiesSkipped / activitiesWithExecution) * 100)
      : null;

  const avgCompletedPerDay =
    daysWithRecordedExecution > 0
      ? Number((activitiesCompleted / daysWithRecordedExecution).toFixed(1))
      : null;

  let travelPace: TravelPaceLabel = 'Insufficient Data';
  let travelPaceExplanation = 'Not enough trip data to determine your travel pace.';

  if (activitiesWithExecution >= 3 && avgCompletedPerDay !== null) {
    if (avgCompletedPerDay <= 2.5) {
      travelPace = 'Relaxed Traveler';
      travelPaceExplanation = `Averaged ${avgCompletedPerDay} completed activities per tracked day across ${daysWithRecordedExecution} day(s).`;
    } else if (avgCompletedPerDay <= 4.0) {
      travelPace = 'Balanced Traveler';
      travelPaceExplanation = `Averaged ${avgCompletedPerDay} completed activities per tracked day across ${daysWithRecordedExecution} day(s).`;
    } else {
      travelPace = 'Fast-Paced Traveler';
      travelPaceExplanation = `Averaged ${avgCompletedPerDay} completed activities per tracked day across ${daysWithRecordedExecution} day(s).`;
    }
  }

  const topDestinations = Array.from(destCounts.entries())
    .map(([destination, tripCount]) => ({ destination, tripCount }))
    .sort((a, b) => b.tripCount - a.tripCount);

  const categoryMetrics: CategoryExecutionMetric[] = Array.from(categoryMap.entries())
    .map(([category, v]) => ({ category, ...v }))
    .sort((a, b) => b.recorded - a.recorded);

  // Evidence-grounded insights (zero fabricated claims)
  const insights: PostTripInsight[] = [];

  if (safeTrips.length === 0) {
    insights.push({
      id: 'no_trips',
      category: 'Travel Behavior',
      title: 'No confirmed trips recorded yet',
      description: 'Confirm a trip in the AI Planner and record actual activities to unlock personalized analytics.',
      evidenceText: '0 confirmed trips available.',
      supported: false,
    });
  } else if (activitiesWithExecution === 0) {
    insights.push({
      id: 'no_execution',
      category: 'Itinerary Efficiency',
      title: 'Execution feedback needed',
      description: 'Use "Record Actual" on activities inside your confirmed trips to measure completion rate, delays, and pace.',
      evidenceText: `${safeTrips.length} confirmed trip(s), 0 recorded execution events.`,
      supported: false,
    });
  } else {
    if (completionRatePercent !== null) {
      insights.push({
        id: 'completion_rate',
        category: 'Itinerary Efficiency',
        title: `Completed ${completionRatePercent}% of tracked activities`,
        description:
          completionRatePercent >= 75
            ? 'Your planned itineraries match your real-world travel rhythm well.'
            : 'Consider scheduling fewer activities per day or leaving more buffer time between stops.',
        evidenceText: `${activitiesCompleted} completed out of ${activitiesWithExecution} tracked stop(s).`,
        supported: activitiesWithExecution >= 3,
      });
    }
    if (startedLate >= 2) {
      insights.push({
        id: 'timing_delays',
        category: 'Travel Behavior',
        title: 'Frequent late starts observed',
        description: 'Adding extra morning or transfer buffers may make future itineraries feel less rushed.',
        evidenceText: `${startedLate} tracked activity start(s) ran behind schedule.`,
        supported: startedLate >= 3,
      });
    }
    if (tookLongerThanPlanned >= 2) {
      insights.push({
        id: 'duration_overrun',
        category: 'Activity Preferences',
        title: 'Longer stays than originally planned',
        description: 'You often enjoy spending extra time at selected stops.',
        evidenceText: `${tookLongerThanPlanned} activity visit(s) exceeded planned duration by >15m.`,
        supported: tookLongerThanPlanned >= 3,
      });
    }
  }

  if (totalEstimatedBudget > 0) {
    insights.push({
      id: 'budget_tracking',
      category: 'Budget Behavior',
      title: 'Actual expenditure records unavailable',
      description: 'Showing planned/estimated trip totals only. Actual spending is never inferred from estimates or test offers.',
      evidenceText: `Across ${safeTrips.length} saved trip(s).`,
      supported: false,
    });
  }

  if (topDestinations.length > 0 && topDestinations[0].tripCount >= 2) {
    insights.push({
      id: 'top_dest',
      category: 'Destination Preferences',
      title: `Repeated interest in ${topDestinations[0].destination}`,
      description: 'You have confirmed multiple trips to this destination.',
      evidenceText: `${topDestinations[0].tripCount} confirmed trips.`,
      supported: true,
    });
  }

  return {
    totalTrips: safeTrips.length,
    uniqueDestinations: destCounts.size,
    totalTravelDays,
    activitiesPlanned,
    activitiesWithExecution,
    activitiesCompleted,
    activitiesSkipped,
    completedOnTime,
    startedLate,
    finishedEarly,
    tookLongerThanPlanned,
    completionRatePercent,
    skippedRatePercent,
    avgCompletedPerDay,
    travelPace,
    travelPaceExplanation,
    totalEstimatedBudget,
    totalActualExpenditure: null,
    topDestinations,
    categoryMetrics,
    insights,
  };
}
