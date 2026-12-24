/**
 * GoTrip AI — Safe Preference Learning Service (Phase 3, Stage 7)
 *
 * Implements conservative, deterministic, explainable preference learning from
 * recorded preference signals (`public.user_preference_signals`) and execution feedback.
 *
 * STRICT LEARNING RULES:
 * 1. One interaction NEVER permanently modifies explicit user preferences.
 * 2. Minimum 3 consistent observations required before marking a pattern as stable.
 * 3. Contradictory signals downgrade stability to `mixed` / `isStable: false`.
 * 4. Skipped activities are neutral observations — NEVER automatically treated as dislikes.
 * 5. Recent signals (<= 60 days) carry higher weight (1.5x) than older signals (1.0x).
 * 6. Missing data is never interpreted as negative preference.
 * 7. Explicit user preferences always override inferred preferences.
 * 8. Users can suppress/override individual inferred categories, reset learned data,
 *    or disable learned behavior entirely without affecting explicit preferences.
 * 9. Zero arbitrary AI confidence percentages.
 */

import { supabase } from './supabaseClient';
import { UserPreferences } from '../types';

export const MIN_STABLE_OBSERVATIONS = 3;
const RECENT_WINDOW_MS = 60 * 24 * 60 * 60 * 1000; // 60 days
const DEDUP_WINDOW_MS = 10 * 1000; // Prevent accidental double-click duplicates
const CONTROLS_KEY_PREFIX = 'gotrip_learning_controls_v1_';

export type PreferenceSignalType =
  | 'like'
  | 'dislike'
  | 'save'
  | 'remove'
  | 'completed'
  | 'skipped'
  | 'started_late'
  | 'finished_early'
  | 'duration_longer'
  | 'duration_shorter'
  | 'style_selected'
  | 'replan_not_interested';

export type PreferenceSignalSource =
  | 'explicit_ui'
  | 'wishlist'
  | 'execution_feedback'
  | 'replan'
  | 'planner';

export interface PreferenceSignalRecord {
  id?: string;
  userId: string;
  category: string;
  signalType: PreferenceSignalType;
  source: PreferenceSignalSource;
  tripId?: string | null;
  activityName?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type InferredSentiment = 'positive' | 'negative' | 'mixed' | 'insufficient_data';

export type ConfidenceLevel = 'very_low' | 'low' | 'moderate' | 'high' | 'very_high';

export type PreferenceScope = 'long_term' | 'trip_specific';

export interface InferredCategoryPreference {
  category: string;
  inferredPreference: InferredSentiment;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  totalObservations: number;
  isStable: boolean;
  isContradictory: boolean;
  /** Deterministic 0..100 confidence score based on count, consistency & recency */
  confidenceScore: number;
  confidenceLevel: ConfidenceLevel;
  confidenceExplanation: string;
  /** 'long_term' when supported across >= 2 distinct trips, otherwise 'trip_specific' */
  scope: PreferenceScope;
  distinctTripCount: number;
  durationLongerCount: number;
  durationShorterCount: number;
  evidenceSummary: string;
  lastObservedAt: string | null;
}

export interface LearnedPreferenceProfile {
  enabled: boolean;
  inferredCategories: InferredCategoryPreference[];
  stablePositiveCategories: string[];
  stableNegativeCategories: string[];
  suppressedCategories: string[];
  confirmedCategories: string[];
  updatedAt: string;
}

interface LearningControls {
  enabled: boolean;
  suppressedCategories: string[];
  confirmedCategories: string[];
}

const recentSignalKeys = new Map<string, number>();

// ─── User Controls (Separate from explicit Supabase user_preferences) ────────

function readControls(userId: string): LearningControls {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(`${CONTROLS_KEY_PREFIX}${userId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          enabled: parsed.enabled !== false,
          suppressedCategories: Array.isArray(parsed.suppressedCategories)
            ? parsed.suppressedCategories.map((c: unknown) => String(c))
            : [],
          confirmedCategories: Array.isArray(parsed.confirmedCategories)
            ? parsed.confirmedCategories.map((c: unknown) => String(c))
            : [],
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { enabled: true, suppressedCategories: [], confirmedCategories: [] };
}

function writeControls(userId: string, controls: LearningControls): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(`${CONTROLS_KEY_PREFIX}${userId}`, JSON.stringify(controls));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function isLearningEnabled(userId: string): boolean {
  return readControls(userId).enabled;
}

export function setLearningEnabled(userId: string, enabled: boolean): void {
  const current = readControls(userId);
  writeControls(userId, { ...current, enabled });
}

export function suppressInferredCategory(userId: string, category: string): void {
  const current = readControls(userId);
  const norm = category.trim();
  if (!norm) return;
  if (!current.suppressedCategories.some((c) => c.toLowerCase() === norm.toLowerCase())) {
    current.suppressedCategories.push(norm);
    writeControls(userId, current);
  }
}

export function unsuppressInferredCategory(userId: string, category: string): void {
  const current = readControls(userId);
  const norm = category.trim().toLowerCase();
  writeControls(userId, {
    ...current,
    suppressedCategories: current.suppressedCategories.filter((c) => c.toLowerCase() !== norm),
  });
}

export function confirmInferredCategory(userId: string, category: string): void {
  const current = readControls(userId);
  const norm = category.trim();
  if (!norm) return;
  const lower = norm.toLowerCase();
  const nextConfirmed = current.confirmedCategories.some((c) => c.toLowerCase() === lower)
    ? current.confirmedCategories
    : [...current.confirmedCategories, norm];
  const nextSuppressed = current.suppressedCategories.filter((c) => c.toLowerCase() !== lower);
  writeControls(userId, {
    ...current,
    confirmedCategories: nextConfirmed,
    suppressedCategories: nextSuppressed,
  });
}

// ─── Signal Recording & Retrieval (RLS-scoped) ───────────────────────────────

export async function recordPreferenceSignal(params: {
  userId: string;
  category: string;
  signalType: PreferenceSignalType;
  source: PreferenceSignalSource;
  tripId?: string | null;
  activityName?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<{ success: boolean; deduplicated?: boolean; error?: string }> {
  const userId = (params.userId || '').trim();
  const category = (params.category || '').trim();
  if (!userId || !category) {
    return { success: false, error: 'userId and category are required.' };
  }

  // Duplicate submission guard (10s window)
  const dedupKey = `${userId}|${category.toLowerCase()}|${params.signalType}|${params.tripId || ''}|${params.activityName || ''}`;
  const lastAt = recentSignalKeys.get(dedupKey);
  if (lastAt && Date.now() - lastAt < DEDUP_WINDOW_MS) {
    return { success: true, deduplicated: true };
  }
  recentSignalKeys.set(dedupKey, Date.now());

  try {
    const { error } = await supabase.from('user_preference_signals').insert({
      user_id: userId,
      category,
      signal_type: params.signalType,
      source: params.source,
      trip_id: params.tripId || null,
      activity_name: params.activityName || null,
      metadata: params.metadata || {},
    });

    if (error) {
      // Gracefully handle environments where migration 007 hasn't been applied yet
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to record preference signal.' };
  }
}

export async function fetchUserPreferenceSignals(
  userId: string,
  limit: number = 250
): Promise<PreferenceSignalRecord[]> {
  if (!userId) return [];
  try {
    const { data, error } = await supabase
      .from('user_preference_signals')
      .select('id, user_id, category, signal_type, source, trip_id, activity_name, metadata, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) {
      return [];
    }

    return data.map((row: any) => ({
      id: row.id,
      userId: String(row.user_id),
      category: String(row.category),
      signalType: row.signal_type as PreferenceSignalType,
      source: row.source as PreferenceSignalSource,
      tripId: row.trip_id || null,
      activityName: row.activity_name || null,
      metadata: row.metadata || {},
      createdAt: String(row.created_at),
    }));
  } catch {
    return [];
  }
}

/**
 * Resets learned preferences and deletes the user's own observation signals ONLY.
 * NEVER modifies or deletes explicit preferences in public.user_preferences.
 */
export async function resetLearnedPreferences(
  userId: string
): Promise<{ success: boolean; error?: string }> {
  if (!userId) return { success: false, error: 'User is not authenticated.' };

  writeControls(userId, {
    enabled: readControls(userId).enabled,
    suppressedCategories: [],
    confirmedCategories: [],
  });
  recentSignalKeys.clear();

  try {
    const { error } = await supabase
      .from('user_preference_signals')
      .delete()
      .eq('user_id', userId);

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to reset learned signals.' };
  }
}

// ─── Pure Deterministic Learning Engine ──────────────────────────────────────

function classifySignalPolarity(signalType: PreferenceSignalType): 'positive' | 'negative' | 'neutral' {
  switch (signalType) {
    case 'like':
    case 'save':
    case 'completed':
      return 'positive';
    case 'dislike':
    case 'remove':
    case 'replan_not_interested':
      return 'negative';
    // IMPORTANT: skipped / delayed / finished_early / duration_* are NEVER automatic dislikes
    case 'skipped':
    case 'started_late':
    case 'finished_early':
    case 'duration_longer':
    case 'duration_shorter':
    case 'style_selected':
    default:
      return 'neutral';
  }
}

function computeConfidenceScore(params: {
  directionalTotal: number;
  posCount: number;
  negCount: number;
  recentCount: number;
  distinctTripCount: number;
  isContradictory: boolean;
}): { score: number; level: ConfidenceLevel; explanation: string } {
  const { directionalTotal, posCount, negCount, recentCount, distinctTripCount, isContradictory } = params;
  if (directionalTotal === 0) {
    return { score: 0, level: 'very_low', explanation: 'No directional observations recorded yet.' };
  }

  // Base volume score (0..55)
  const volumeScore =
    directionalTotal === 1
      ? 15
      : directionalTotal === 2
      ? 30
      : directionalTotal === 3
      ? 42
      : directionalTotal <= 5
      ? 50
      : 55;

  // Consistency score (0..30)
  const majority = Math.max(posCount, negCount);
  const consistencyRatio = majority / directionalTotal;
  const consistencyScore = Math.round(consistencyRatio * 30);

  // Recency & cross-trip score (0..15)
  const recencyRatio = recentCount / directionalTotal;
  const recencyBonus = Math.round(recencyRatio * 10);
  const multiTripBonus = distinctTripCount >= 2 ? 5 : 0;

  let score = Math.min(100, volumeScore + consistencyScore + recencyBonus + multiTripBonus);
  if (isContradictory) {
    score = Math.min(score, 40);
  }

  const level: ConfidenceLevel =
    score >= 85
      ? 'very_high'
      : score >= 70
      ? 'high'
      : score >= 50
      ? 'moderate'
      : score >= 30
      ? 'low'
      : 'very_low';

  const explanation = `Count: ${directionalTotal} directional obs (${Math.round(consistencyRatio * 100)}% consistent), ${recentCount} recent (<=60d), across ${distinctTripCount || 1} trip(s).`;
  return { score, level, explanation };
}

/**
 * Aggregates raw preference signals into conservative, explainable inferred preferences.
 * Pure function — easy to unit test with zero network calls.
 */
export function inferPreferencesFromSignals(
  signals: PreferenceSignalRecord[],
  options?: {
    nowMs?: number;
    enabled?: boolean;
    suppressedCategories?: string[];
    confirmedCategories?: string[];
    explicitPreferences?: UserPreferences | null;
  }
): LearnedPreferenceProfile {
  const nowMs = options?.nowMs ?? Date.now();
  const enabled = options?.enabled !== false;
  const suppressedCategories = options?.suppressedCategories || [];
  const confirmedCategories = options?.confirmedCategories || [];
  const suppressedSet = new Set(suppressedCategories.map((c) => c.toLowerCase()));

  const grouped = new Map<
    string,
    {
      displayCategory: string;
      posCount: number;
      negCount: number;
      neutralCount: number;
      recentDirectionalCount: number;
      posWeight: number;
      negWeight: number;
      durationLongerCount: number;
      durationShorterCount: number;
      tripIds: Set<string>;
      lastObservedAt: string | null;
    }
  >();

  for (const sig of signals || []) {
    const key = (sig.category || '').trim().toLowerCase();
    if (!key) continue;

    // External disruption guard: weather-related skips never count as negative evidence
    const metaReason = String((sig.metadata as any)?.reason || '').toLowerCase();
    const excludeFlag = Boolean((sig.metadata as any)?.excludeFromPreferenceLearning);
    const isExternalDisruption = metaReason === 'weather' || metaReason === 'closed' || excludeFlag;

    if (!grouped.has(key)) {
      grouped.set(key, {
        displayCategory: sig.category.trim(),
        posCount: 0,
        negCount: 0,
        neutralCount: 0,
        recentDirectionalCount: 0,
        posWeight: 0,
        negWeight: 0,
        durationLongerCount: 0,
        durationShorterCount: 0,
        tripIds: new Set<string>(),
        lastObservedAt: null,
      });
    }

    const bucket = grouped.get(key)!;
    if (sig.tripId) bucket.tripIds.add(sig.tripId);

    const sigTimeMs = new Date(sig.createdAt).getTime();
    const isRecent = !Number.isNaN(sigTimeMs) && nowMs - sigTimeMs <= RECENT_WINDOW_MS;
    const weight = isRecent ? 1.5 : 1.0;

    if (!bucket.lastObservedAt || (sig.createdAt && sig.createdAt > bucket.lastObservedAt)) {
      bucket.lastObservedAt = sig.createdAt;
    }

    const polarity = isExternalDisruption ? 'neutral' : classifySignalPolarity(sig.signalType);
    if (polarity === 'positive') {
      bucket.posCount += 1;
      bucket.posWeight += weight;
      if (isRecent) bucket.recentDirectionalCount += 1;
    } else if (polarity === 'negative') {
      bucket.negCount += 1;
      bucket.negWeight += weight;
      if (isRecent) bucket.recentDirectionalCount += 1;
    } else {
      bucket.neutralCount += 1;
    }

    if (sig.signalType === 'duration_longer') bucket.durationLongerCount += 1;
    if (sig.signalType === 'duration_shorter') bucket.durationShorterCount += 1;
  }

  // Explicit preferences always take priority over inferred preferences
  const explicitLikes = new Set(
    Object.entries(options?.explicitPreferences?.interests || {})
      .filter(([, score]) => (score as number) > 0)
      .map(([cat]) => cat.toLowerCase())
  );
  const explicitDislikes = new Set(
    (options?.explicitPreferences?.dislikedInterests || []).map((cat) => cat.toLowerCase())
  );

  const inferredCategories: InferredCategoryPreference[] = [];
  const stablePositiveCategories: string[] = [];
  const stableNegativeCategories: string[] = [];

  for (const [key, b] of grouped.entries()) {
    const directionalTotal = b.posCount + b.negCount;
    const totalObservations = directionalTotal + b.neutralCount;

    let inferredPreference: InferredSentiment = 'insufficient_data';
    let isStable = false;
    let isContradictory = false;

    if (directionalTotal >= MIN_STABLE_OBSERVATIONS) {
      const minorityRatio = Math.min(b.posCount, b.negCount) / directionalTotal;
      if (minorityRatio >= 0.34) {
        inferredPreference = 'mixed';
        isContradictory = true;
        isStable = false;
      } else if (b.posWeight > b.negWeight) {
        inferredPreference = 'positive';
        isStable = true;
      } else if (b.negWeight > b.posWeight) {
        inferredPreference = 'negative';
        isStable = true;
      }
    }

    const parts: string[] = [];
    if (b.posCount > 0) parts.push(`${b.posCount} positive`);
    if (b.negCount > 0) parts.push(`${b.negCount} negative`);
    if (b.neutralCount > 0) parts.push(`${b.neutralCount} neutral (e.g. skipped/timing)`);

    let evidenceSummary = `Observed ${parts.join(', ')} signal(s) for ${b.displayCategory}.`;
    if (isContradictory) {
      evidenceSummary += ' Signals are contradictory; not treated as a stable preference.';
    } else if (!isStable) {
      evidenceSummary += ` Fewer than ${MIN_STABLE_OBSERVATIONS} consistent directional observations.`;
    }
    if (b.durationLongerCount >= MIN_STABLE_OBSERVATIONS) {
      evidenceSummary += ` ${b.displayCategory} visits frequently take longer than planned (${b.durationLongerCount} times).`;
    } else if (b.durationShorterCount >= MIN_STABLE_OBSERVATIONS) {
      evidenceSummary += ` ${b.displayCategory} visits frequently finish earlier than planned (${b.durationShorterCount} times).`;
    }

    const distinctTripCount = b.tripIds.size;
    const scope: PreferenceScope = distinctTripCount >= 2 ? 'long_term' : 'trip_specific';
    const conf = computeConfidenceScore({
      directionalTotal,
      posCount: b.posCount,
      negCount: b.negCount,
      recentCount: b.recentDirectionalCount,
      distinctTripCount,
      isContradictory,
    });

    inferredCategories.push({
      category: b.displayCategory,
      inferredPreference,
      positiveCount: b.posCount,
      negativeCount: b.negCount,
      neutralCount: b.neutralCount,
      totalObservations,
      isStable,
      isContradictory,
      confidenceScore: conf.score,
      confidenceLevel: conf.level,
      confidenceExplanation: conf.explanation,
      scope,
      distinctTripCount,
      durationLongerCount: b.durationLongerCount,
      durationShorterCount: b.durationShorterCount,
      evidenceSummary,
      lastObservedAt: b.lastObservedAt,
    });

    // Respect user enable flag, suppression list, and explicit preferences
    if (enabled && isStable && !suppressedSet.has(key)) {
      if (inferredPreference === 'positive' && !explicitDislikes.has(key)) {
        stablePositiveCategories.push(b.displayCategory);
      } else if (inferredPreference === 'negative' && !explicitLikes.has(key)) {
        stableNegativeCategories.push(b.displayCategory);
      }
    }
  }

  return {
    enabled,
    inferredCategories: inferredCategories.sort((a, b) => b.totalObservations - a.totalObservations),
    stablePositiveCategories,
    stableNegativeCategories,
    suppressedCategories,
    confirmedCategories,
    updatedAt: new Date().toISOString(),
  };
}

export async function getLearnedPreferenceProfile(
  userId: string,
  explicitPreferences?: UserPreferences | null
): Promise<LearnedPreferenceProfile> {
  const controls = readControls(userId);
  if (!controls.enabled) {
    return {
      enabled: false,
      inferredCategories: [],
      stablePositiveCategories: [],
      stableNegativeCategories: [],
      suppressedCategories: controls.suppressedCategories,
      confirmedCategories: controls.confirmedCategories,
      updatedAt: new Date().toISOString(),
    };
  }
  const signals = await fetchUserPreferenceSignals(userId);
  return inferPreferencesFromSignals(signals, {
    enabled: controls.enabled,
    suppressedCategories: controls.suppressedCategories,
    confirmedCategories: controls.confirmedCategories,
    explicitPreferences,
  });
}
