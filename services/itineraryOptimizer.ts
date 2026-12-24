/**
 * GoTrip AI — Smart Itinerary Optimizer (Phase 3, Stage 3)
 *
 * Optimizes daily itinerary sequencing and scheduling using:
 * - Haversine distance for geographic clustering when real coordinates exist.
 * - Optional OSRM route travel-time enrichment via existing fetchRouteData().
 * - Travel pace guidelines (Relaxed / Moderate / Packed).
 * - Non-overlapping time slots with rest breaks and verified opening-hours support.
 * - Strict preservation of manually selected/pinned and replanned activities.
 *
 * RULES:
 * - Never invents coordinates, distances, travel times, or opening hours.
 * - Reuses parseTimeToMinutes / formatMinutesToTime from executionService.ts.
 * - Reuses buildOrderingExplanations from explanationService.ts.
 */

import { ActivityExplanation, ActivityExecution } from '../types';
import { formatMinutesToTime, parseTimeToMinutes } from './executionService';
import { fetchRouteData } from './geminiService';
import { buildOrderingExplanations } from './explanationService';

export interface OpeningHoursWindow {
  /** Verified opening time in minutes from midnight (0-1439) */
  openMinutes: number;
  /** Verified closing time in minutes from midnight (0-1439) */
  closeMinutes: number;
}

export interface OptimizableActivity {
  time: string;
  name: string;
  description: string;
  icon: 'food' | 'activity' | 'travel';
  latitude?: number;
  longitude?: number;
  durationMinutes?: number;
  travelTimeFromPrev?: string;
  openingHours?: OpeningHoursWindow;
  isPinned?: boolean;
  isReplanned?: boolean;
  replanReason?: string;
  explanation?: ActivityExplanation;
  actualExecution?: ActivityExecution;
}

export interface PaceGuideline {
  label: string;
  minActivities: number;
  maxActivities: number;
  breakMinutes: number;
  defaultDurationMinutes: number;
}

export const PACE_GUIDELINES: Record<'relaxed' | 'moderate' | 'packed', PaceGuideline> = {
  relaxed: {
    label: 'Relaxed',
    minActivities: 2,
    maxActivities: 3,
    breakMinutes: 45,
    defaultDurationMinutes: 105,
  },
  moderate: {
    label: 'Moderate',
    minActivities: 3,
    maxActivities: 4,
    breakMinutes: 30,
    defaultDurationMinutes: 90,
  },
  packed: {
    label: 'Packed',
    minActivities: 4,
    maxActivities: 5,
    breakMinutes: 15,
    defaultDurationMinutes: 75,
  },
};

export function getPaceGuideline(tripPace?: string): PaceGuideline {
  const norm = (tripPace || 'Moderate').trim().toLowerCase();
  if (norm.includes('relax')) return PACE_GUIDELINES.relaxed;
  if (norm.includes('pack') || norm.includes('fast') || norm.includes('busy')) return PACE_GUIDELINES.packed;
  return PACE_GUIDELINES.moderate;
}

export function hasValidCoords(act: { latitude?: number; longitude?: number }): boolean {
  return (
    typeof act.latitude === 'number' &&
    typeof act.longitude === 'number' &&
    Number.isFinite(act.latitude) &&
    Number.isFinite(act.longitude) &&
    act.latitude >= -90 &&
    act.latitude <= 90 &&
    act.longitude >= -180 &&
    act.longitude <= 180
  );
}

/**
 * Computes exact Haversine great-circle distance in kilometers between two coordinate pairs.
 */
export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function totalPathDistanceKm(list: OptimizableActivity[]): number | null {
  const coordItems = list.filter(hasValidCoords);
  if (coordItems.length < 2) return null;
  let total = 0;
  for (let i = 1; i < coordItems.length; i++) {
    total += haversineDistanceKm(
      coordItems[i - 1].latitude!,
      coordItems[i - 1].longitude!,
      coordItems[i].latitude!,
      coordItems[i].longitude!
    );
  }
  return total;
}

function isUserLocked(act: OptimizableActivity): boolean {
  return Boolean(act.isPinned || act.isReplanned || act.actualExecution);
}

/**
 * Groups nearby flexible activities using nearest-neighbor ordering when valid coordinates exist.
 * Preserves pinned, replanned, and already-executed activities in their exact slot positions.
 * Never invents coordinates; preserves existing order when coordinates are missing.
 */
export function orderActivitiesGeographically(activities: OptimizableActivity[]): {
  ordered: OptimizableActivity[];
  reordered: boolean;
  distanceSavedKm: number;
  preservedLockedCount: number;
} {
  if (activities.length <= 2) {
    return {
      ordered: [...activities],
      reordered: false,
      distanceSavedKm: 0,
      preservedLockedCount: activities.filter(isUserLocked).length,
    };
  }

  const preservedLockedCount = activities.filter(isUserLocked).length;

  // Separate locked slots vs flexible slots with valid coordinates
  const flexibleIndices: number[] = [];
  for (let i = 0; i < activities.length; i++) {
    if (!isUserLocked(activities[i]) && hasValidCoords(activities[i])) {
      flexibleIndices.push(i);
    }
  }

  // Need at least 3 flexible geolocated stops to meaningfully reorder
  if (flexibleIndices.length < 3) {
    return {
      ordered: [...activities],
      reordered: false,
      distanceSavedKm: 0,
      preservedLockedCount,
    };
  }

  const originalFlex = flexibleIndices.map((idx) => activities[idx]);
  const originalDist = totalPathDistanceKm(originalFlex) ?? 0;

  // Nearest-neighbor greedy ordering starting from the first flexible activity
  const remaining = [...originalFlex];
  const nnOrder: OptimizableActivity[] = [remaining.shift()!];

  while (remaining.length > 0) {
    const current = nnOrder[nnOrder.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const d = haversineDistanceKm(
        current.latitude!,
        current.longitude!,
        remaining[i].latitude!,
        remaining[i].longitude!
      );
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    nnOrder.push(remaining.splice(bestIdx, 1)[0]);
  }

  const optimizedDist = totalPathDistanceKm(nnOrder) ?? 0;
  const savedKm = Math.max(0, originalDist - optimizedDist);

  // Only adopt the new order if it actually reduces distance
  if (savedKm <= 0.1) {
    return {
      ordered: [...activities],
      reordered: false,
      distanceSavedKm: 0,
      preservedLockedCount,
    };
  }

  const result = [...activities];
  flexibleIndices.forEach((slotIdx, i) => {
    result[slotIdx] = nnOrder[i];
  });

  return {
    ordered: result,
    reordered: true,
    distanceSavedKm: savedKm,
    preservedLockedCount,
  };
}

export interface OptimizeDayResult {
  activities: OptimizableActivity[];
  warnings: string[];
  notes: string[];
  totalPlannedMinutes: number;
  distanceSavedKm: number;
  reordered: boolean;
}

/**
 * Optimizes a single day's itinerary order and non-overlapping schedule.
 * Preserves manually pinned, replanned, and executed activities.
 */
export function optimizeDayItinerary(
  activities: OptimizableActivity[],
  options?: {
    tripPace?: string;
    dayStartMinutes?: number; // Default 09:00 AM (540)
    dayEndMinutes?: number; // Default 09:00 PM (1260)
    travelMinutesBetween?: number[]; // Optional real OSRM travel minutes per leg (i-1 -> i)
  }
): OptimizeDayResult {
  const guideline = getPaceGuideline(options?.tripPace);
  const dayStart = options?.dayStartMinutes ?? 9 * 60;
  const dayEnd = options?.dayEndMinutes ?? 21 * 60;
  const travelLegs = options?.travelMinutesBetween || [];

  const geo = orderActivitiesGeographically(activities);
  const warnings: string[] = [];
  const shiftedForOpeningHours: string[] = [];
  let breaksAdded = 0;
  let totalPlannedMinutes = 0;
  let cursor = dayStart;

  const scheduled: OptimizableActivity[] = geo.ordered.map((act, idx) => {
    const duration =
      typeof act.durationMinutes === 'number' && act.durationMinutes > 0
        ? act.durationMinutes
        : guideline.defaultDurationMinutes;

    // Never overwrite times of manually locked / replanned / executed activities
    if (isUserLocked(act)) {
      const explicitStart = parseTimeToMinutes(act.time);
      if (explicitStart !== null) {
        cursor = Math.max(cursor, explicitStart + duration);
      }
      totalPlannedMinutes += duration;
      return { ...act, durationMinutes: duration };
    }

    // Add real travel buffer if provided (never invented)
    const legTravel = idx > 0 && typeof travelLegs[idx - 1] === 'number' ? travelLegs[idx - 1] : 0;
    const breakBuf = idx > 0 ? guideline.breakMinutes : 0;
    if (breakBuf > 0) breaksAdded += 1;

    const existingStart = parseTimeToMinutes(act.time);
    let proposedStart =
      idx === 0 && existingStart !== null
        ? existingStart
        : idx === 0
        ? dayStart
        : cursor + legTravel + breakBuf;

    // Respect existing non-overlapping start if later than cursor
    if (existingStart !== null && existingStart > proposedStart) {
      proposedStart = existingStart;
    }

    // Enforce verified opening hours when supplied
    if (act.openingHours) {
      if (proposedStart < act.openingHours.openMinutes) {
        proposedStart = act.openingHours.openMinutes;
        shiftedForOpeningHours.push(act.name);
      }
      if (proposedStart + duration > act.openingHours.closeMinutes) {
        warnings.push(
          `"${act.name}" (${duration} min) may not finish before verified closing time (${formatMinutesToTime(act.openingHours.closeMinutes)}).`
        );
      }
    }

    if (proposedStart + duration > dayEnd) {
      warnings.push(
        `"${act.name}" extends past ${formatMinutesToTime(dayEnd)}; consider moving it to another day or choosing a lighter pace.`
      );
    }

    cursor = proposedStart + duration;
    totalPlannedMinutes += duration;

    return {
      ...act,
      time: formatMinutesToTime(proposedStart),
      durationMinutes: duration,
    };
  });

  if (scheduled.length > guideline.maxActivities) {
    warnings.push(
      `This day has ${scheduled.length} activities, which exceeds the ${guideline.label} guideline of ${guideline.maxActivities}.`
    );
  }

  const osrmLegCount = travelLegs.filter((m) => typeof m === 'number' && m > 0).length;
  const notes = buildOrderingExplanations({
    reorderedByDistance: geo.reordered,
    distanceSavedKm: geo.distanceSavedKm,
    osrmLegCount,
    breaksAdded,
    shiftedForOpeningHours,
    preservedUserLockedCount: geo.preservedLockedCount,
    paceLabel: guideline.label,
    maxRecommendedActivities: guideline.maxActivities,
    actualActivityCount: scheduled.length,
  });

  return {
    activities: scheduled,
    warnings,
    notes,
    totalPlannedMinutes,
    distanceSavedKm: geo.distanceSavedKm,
    reordered: geo.reordered,
  };
}

/**
 * Optionally enriches a day's itinerary with real OSRM travel times between consecutive
 * activities that have valid coordinates. Never invents travel times on failure.
 */
export async function optimizeDayItineraryWithOSRM(
  activities: OptimizableActivity[],
  options?: {
    tripPace?: string;
    dayStartMinutes?: number;
    dayEndMinutes?: number;
  }
): Promise<OptimizeDayResult> {
  const geo = orderActivitiesGeographically(activities);
  const travelMinutesBetween: number[] = [];

  for (let i = 1; i < geo.ordered.length; i++) {
    const prev = geo.ordered[i - 1];
    const curr = geo.ordered[i];
    if (hasValidCoords(prev) && hasValidCoords(curr)) {
      try {
        const route = await fetchRouteData(
          { lat: prev.latitude!, lng: prev.longitude! },
          { lat: curr.latitude!, lng: curr.longitude! }
        );
        if (route?.durationText) {
          curr.travelTimeFromPrev = route.durationText;
          const hrMatch = route.durationText.match(/(\d+)\s*hr/i);
          const minMatch = route.durationText.match(/(\d+)\s*min/i);
          const parsedMins =
            (hrMatch ? Number(hrMatch[1]) * 60 : 0) +
            (minMatch ? Number(minMatch[1]) : 0);
          if (parsedMins > 0) {
            travelMinutesBetween[i - 1] = parsedMins;
          }
        }
      } catch {
        // Non-fatal: continue without invented travel time
      }
    }
  }

  return optimizeDayItinerary(geo.ordered, {
    ...options,
    travelMinutesBetween,
  });
}
