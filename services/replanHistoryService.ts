/**
 * GoTrip AI — Replanning History & Undo Service (Stage 2)
 *
 * Tracks user-accepted itinerary replacements so travellers can:
 * - Review past replanning decisions (active vs undone).
 * - Safely undo sequential replacements (LIFO) without losing execution feedback.
 * - Survive page refreshes per authenticated user + trip ID.
 *
 * Scoped strictly to userId + tripId; never deletes historical entries on undo.
 */

import { ItineraryActivity } from './replanService';

export interface ReplanHistoryEntry {
  id: string;
  tripId: string;
  dayNumber: number;
  activityIndex: number;
  originalActivity: ItineraryActivity;
  replacementActivity: ItineraryActivity;
  reason: string;
  selectionSource: 'ai_recommended' | 'manual';
  appliedAt: string;
  status: 'active' | 'undone';
  undoneAt?: string;
}

const STORAGE_PREFIX = 'gotrip_replan_history_v1_';

function storageKey(userId: string, tripId: string): string {
  return `${STORAGE_PREFIX}${userId || 'anon'}_${tripId || 'draft'}`;
}

export function getReplanHistory(userId: string, tripId: string): ReplanHistoryEntry[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(storageKey(userId, tripId));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as ReplanHistoryEntry[]) : [];
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

function saveReplanHistory(userId: string, tripId: string, entries: ReplanHistoryEntry[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(storageKey(userId, tripId), JSON.stringify(entries));
    }
  } catch {
    // Ignore quota errors
  }
}

export function recordReplanChange(params: {
  userId: string;
  tripId: string;
  dayNumber: number;
  activityIndex: number;
  originalActivity: ItineraryActivity;
  replacementActivity: ItineraryActivity;
  reason: string;
  selectionSource?: 'ai_recommended' | 'manual';
}): ReplanHistoryEntry {
  const existing = getReplanHistory(params.userId, params.tripId);
  const entry: ReplanHistoryEntry = {
    id: `replan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tripId: params.tripId,
    dayNumber: params.dayNumber,
    activityIndex: params.activityIndex,
    originalActivity: params.originalActivity,
    replacementActivity: params.replacementActivity,
    reason: params.reason,
    selectionSource: params.selectionSource || 'manual',
    appliedAt: new Date().toISOString(),
    status: 'active',
  };
  saveReplanHistory(params.userId, params.tripId, [entry, ...existing].slice(0, 50));
  return entry;
}

/**
 * Undoes the most recent active replanning entry (LIFO).
 * Marks it 'undone' without deleting historical records.
 */
export function undoLatestReplan(
  userId: string,
  tripId: string
): ReplanHistoryEntry | null {
  const entries = getReplanHistory(userId, tripId);
  const activeIdx = entries.findIndex((e) => e.status === 'active');
  if (activeIdx === -1) return null;

  const target: ReplanHistoryEntry = {
    ...entries[activeIdx],
    status: 'undone',
    undoneAt: new Date().toISOString(),
  };
  entries[activeIdx] = target;
  saveReplanHistory(userId, tripId, entries);
  return target;
}
