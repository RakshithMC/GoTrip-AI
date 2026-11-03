/**
 * GoTrip AI — Record Actual Activity Execution Modal (Feature 4)
 *
 * Lightweight, touch-friendly modal for recording actual activity execution:
 * - Status selection: Completed, Skipped, Started Late, Finished Early, Not Visited.
 * - Optional actual start/end times with "Just completed now" quick button.
 * - Automatic computation of delay and duration difference.
 * - Optional 1-5 star rating and short user note.
 * - Adheres strictly to GoTrip AI design language and dark mode.
 */

import React, { useState } from 'react';
import { X, CheckCircle, Clock, Star, AlertTriangle, ArrowRight, Sparkles } from 'lucide-react';
import {
  ActivityExecution,
  ActivityExecutionStatus,
} from '../types';
import {
  computeExecutionDifferences,
  getCurrentFormattedTime,
  getPlannedDurationMinutes,
} from '../services/executionService';

interface RecordActualModalProps {
  isOpen: boolean;
  onClose: () => void;
  activityName: string;
  plannedTime: string;
  currentExecution?: ActivityExecution;
  onSave: (execution: ActivityExecution) => Promise<void> | void;
}

const STATUS_OPTIONS: { id: ActivityExecutionStatus; label: string; desc: string; icon: string }[] = [
  { id: 'completed', label: 'Completed', desc: 'Visited as planned or with slight timing differences', icon: '✓' },
  { id: 'started_late', label: 'Started Late', desc: 'Arrived or began significantly after planned start', icon: '⏰' },
  { id: 'finished_early', label: 'Finished Early', desc: 'Left earlier than estimated duration', icon: '⚡' },
  { id: 'skipped', label: 'Skipped', desc: 'Chose not to visit or replaced with rest', icon: '✕' },
  { id: 'not_visited', label: 'Not Visited', desc: 'Could not access or was closed', icon: '⛔' },
];

export const RecordActualModal: React.FC<RecordActualModalProps> = ({
  isOpen,
  onClose,
  activityName,
  plannedTime,
  currentExecution,
  onSave,
}) => {
  const [status, setStatus] = useState<ActivityExecutionStatus>(
    currentExecution?.status || 'completed'
  );

  const planned = getPlannedDurationMinutes(plannedTime);
  const [actualStartTime, setActualStartTime] = useState<string>(
    currentExecution?.actualStartTime || plannedTime.split(/[-–—]/)[0]?.trim() || '09:00 AM'
  );
  const [actualEndTime, setActualEndTime] = useState<string>(
    currentExecution?.actualEndTime || (plannedTime.split(/[-–—]/)[1]?.trim() || '')
  );

  const [userRating, setUserRating] = useState<number | undefined>(
    currentExecution?.userRating
  );
  const [userNote, setUserNote] = useState<string>(
    currentExecution?.userNote || ''
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const isTimingApplicable = status !== 'skipped' && status !== 'not_visited';

  // Preview computations
  const diffs = computeExecutionDifferences({
    plannedTime,
    actualStatus: status,
    actualStartTime: isTimingApplicable ? actualStartTime : undefined,
    actualEndTime: isTimingApplicable ? actualEndTime : undefined,
  });

  const handleJustNow = () => {
    const nowTime = getCurrentFormattedTime();
    setActualEndTime(nowTime);
    if (!actualStartTime) {
      setActualStartTime(plannedTime.split(/[-–—]/)[0]?.trim() || nowTime);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsSaving(true);

    try {
      const finalDiffs = computeExecutionDifferences({
        plannedTime,
        actualStatus: status,
        actualStartTime: isTimingApplicable ? actualStartTime : undefined,
        actualEndTime: isTimingApplicable ? actualEndTime : undefined,
      });

      const payload: ActivityExecution = {
        status,
        actualStartTime: isTimingApplicable ? actualStartTime : undefined,
        actualEndTime: isTimingApplicable && actualEndTime ? actualEndTime : undefined,
        actualDurationMinutes: finalDiffs.actualDurationMinutes,
        delayMinutes: finalDiffs.delayMinutes,
        durationDifferenceMinutes: finalDiffs.durationDifferenceMinutes,
        userRating: userRating || undefined,
        userNote: userNote.trim() ? userNote.trim().slice(0, 300) : undefined,
        recordedAt: new Date().toISOString(),
      };

      await onSave(payload);
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to save trip feedback. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[250] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in p-0 sm:p-4">
      <div className="bg-white dark:bg-slate-900 w-full sm:max-w-lg rounded-t-[2rem] sm:rounded-[2rem] shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-800 animate-slide-up max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-50 dark:bg-indigo-900/30 rounded-xl text-indigo-600 dark:text-indigo-400">
              <CheckCircle size={18} />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white leading-tight">
                Record Actual Travel
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium truncate max-w-[260px]">
                {activityName}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Form Content */}
        <form onSubmit={handleSubmit} className="px-6 py-4 space-y-4 overflow-y-auto flex-1">
          {errorMessage && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-center gap-2 text-xs font-bold text-red-600 dark:text-red-400">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Planned Reference Banner */}
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-700/60 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">
                Planned Schedule
              </p>
              <p className="text-xs font-extrabold text-slate-800 dark:text-slate-200 mt-0.5">
                {plannedTime} (~{planned.durationMinutes} min)
              </p>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950 px-2 py-0.5 rounded-md">
                Original Plan
              </span>
            </div>
          </div>

          {/* Status Selection */}
          <div className="space-y-1.5">
            <label className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Actual Status
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatus(opt.id)}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    status === opt.id
                      ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-900/30 text-indigo-900 dark:text-indigo-200 shadow-xs'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <span>{opt.icon}</span>
                    <span className="truncate">{opt.label}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Timing Section (only if not skipped) */}
          {isTimingApplicable && (
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-100 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Clock size={13} className="text-indigo-500" /> Actual Times
                </span>
                <button
                  type="button"
                  onClick={handleJustNow}
                  className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                >
                  <Sparkles size={11} /> Just completed now
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">
                    Actual Start
                  </label>
                  <input
                    type="text"
                    value={actualStartTime}
                    onChange={(e) => setActualStartTime(e.target.value)}
                    placeholder="e.g. 09:20 AM"
                    className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">
                    Actual End (optional)
                  </label>
                  <input
                    type="text"
                    value={actualEndTime}
                    onChange={(e) => setActualEndTime(e.target.value)}
                    placeholder="e.g. 11:10 AM"
                    className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Real-time comparison metrics */}
              {(diffs.delayMinutes !== undefined || diffs.actualDurationMinutes !== undefined) && (
                <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center gap-4 text-xs font-bold">
                  {diffs.delayMinutes !== undefined && (
                    <span className={`flex items-center gap-1 ${
                      diffs.delayMinutes === 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : diffs.delayMinutes > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-blue-600 dark:text-blue-400'
                    }`}>
                      Delay: {diffs.delayMinutes > 0 ? `+${diffs.delayMinutes}` : diffs.delayMinutes} min
                    </span>
                  )}
                  {diffs.actualDurationMinutes !== undefined && (
                    <span className="text-slate-600 dark:text-slate-300">
                      Duration: {diffs.actualDurationMinutes} min ({
                        diffs.durationDifferenceMinutes !== undefined && diffs.durationDifferenceMinutes > 0
                          ? `+${diffs.durationDifferenceMinutes} min`
                          : `${diffs.durationDifferenceMinutes} min`
                      })
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Rating (Optional) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                How was this activity? (Optional)
              </label>
              {userRating && (
                <button
                  type="button"
                  onClick={() => setUserRating(undefined)}
                  className="text-[10px] text-slate-400 hover:text-slate-600"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setUserRating(star)}
                  className="p-1 text-slate-300 dark:text-slate-600 hover:text-amber-400 transition-colors"
                >
                  <Star
                    size={22}
                    className={
                      userRating && userRating >= star
                        ? 'text-amber-400 fill-amber-400'
                        : ''
                    }
                  />
                </button>
              ))}
              {userRating && (
                <span className="text-xs font-bold text-amber-500 ml-1">
                  {userRating}/5
                </span>
              )}
            </div>
          </div>

          {/* User Note (Optional) */}
          <div className="space-y-1">
            <label className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Traveler Note (Optional)
            </label>
            <textarea
              value={userNote}
              onChange={(e) => setUserNote(e.target.value.slice(0, 300))}
              placeholder="e.g. Queue was longer than expected, scenic sunset view."
              rows={2}
              className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none focus:border-indigo-500 resize-none"
            />
            <p className="text-[10px] text-slate-400 text-right">{userNote.length}/300</p>
          </div>

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-md shadow-indigo-500/25 flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save Actual Travel'}
              <ArrowRight size={13} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default RecordActualModal;
