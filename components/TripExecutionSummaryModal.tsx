/**
 * GoTrip AI — Planned vs Actual Trip Learning Summary Modal (Feature 4)
 *
 * Displays aggregated real-world comparison between planned itinerary
 * and actual traveler execution:
 * - Total planned, completed, skipped stops.
 * - Average start delay (min) and extra duration (min).
 * - On-time execution ratio.
 * - Day-by-day execution breakdown.
 * - Learned behavioural pattern summary (with minimum observation count rule).
 */

import React from 'react';
import { X, CheckCircle, Clock, AlertTriangle, TrendingUp, Calendar, Sparkles } from 'lucide-react';
import { DailyItinerary, DreamTripResult } from '../types';
import {
  calculateTripExecutionSummary,
  aggregateUserBehavior,
} from '../services/executionService';

interface TripExecutionSummaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  trip: DreamTripResult;
  allUserTrips?: DreamTripResult[];
}

export const TripExecutionSummaryModal: React.FC<TripExecutionSummaryModalProps> = ({
  isOpen,
  onClose,
  trip,
  allUserTrips,
}) => {
  if (!isOpen) return null;

  const summary = calculateTripExecutionSummary(trip.itinerary || []);
  const behavior = aggregateUserBehavior(allUserTrips && allUserTrips.length > 0 ? allUserTrips : [trip]);

  return (
    <div className="fixed inset-0 z-[250] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in p-0 sm:p-4">
      <div className="bg-white dark:bg-slate-900 w-full sm:max-w-xl md:max-w-2xl lg:max-w-3xl rounded-t-[2rem] sm:rounded-[2rem] shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-800 animate-slide-up max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-50 dark:bg-emerald-900/30 rounded-xl text-emerald-600 dark:text-emerald-400">
              <TrendingUp size={18} />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white leading-tight">
                Planned vs Actual Trip Summary
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                {trip.destination} • {trip.dates}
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

        {/* Content */}
        <div className="px-6 py-5 space-y-5 overflow-y-auto flex-1">
          {/* Top Key Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-700/60 text-center">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Planned</p>
              <p className="text-xl font-black text-slate-900 dark:text-white mt-0.5">
                {summary.activitiesPlanned}
              </p>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5">activities</p>
            </div>

            <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-2xl border border-emerald-100 dark:border-emerald-900/40 text-center">
              <p className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Completed</p>
              <p className="text-xl font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                {summary.activitiesCompleted}
              </p>
              <p className="text-[10px] text-emerald-600/80 font-medium mt-0.5">visited</p>
            </div>

            <div className="p-3 bg-amber-50/70 dark:bg-amber-950/30 rounded-2xl border border-amber-100 dark:border-amber-900/40 text-center">
              <p className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider">Skipped</p>
              <p className="text-xl font-black text-amber-700 dark:text-amber-300 mt-0.5">
                {summary.activitiesSkipped}
              </p>
              <p className="text-[10px] text-amber-600/80 font-medium mt-0.5">stops</p>
            </div>

            <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/30 rounded-2xl border border-indigo-100 dark:border-indigo-900/40 text-center">
              <p className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">Avg Delay</p>
              <p className="text-xl font-black text-indigo-700 dark:text-indigo-300 mt-0.5">
                {summary.averageStartDelayMinutes > 0 ? `+${summary.averageStartDelayMinutes}` : summary.averageStartDelayMinutes}m
              </p>
              <p className="text-[10px] text-indigo-600/80 font-medium mt-0.5">from schedule</p>
            </div>
          </div>

          {/* Time Pacing Card */}
          <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-700 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
              <span className="flex items-center gap-1.5">
                <Clock size={14} className="text-indigo-500" /> Average Extra Duration
              </span>
              <span className={summary.averageExtraActivityMinutes >= 0 ? 'text-amber-600 dark:text-amber-400' : 'text-blue-600 dark:text-blue-400'}>
                {summary.averageExtraActivityMinutes >= 0 ? `+${summary.averageExtraActivityMinutes}` : summary.averageExtraActivityMinutes} min per completed stop
              </span>
            </div>
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
              <span className="flex items-center gap-1.5">
                <CheckCircle size={14} className="text-emerald-500" /> On-Time Execution
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {summary.onTimeActivitiesCount} / {summary.activitiesCompleted} activities within 15m
              </span>
            </div>
          </div>

          {/* Day Breakdown Section */}
          <div className="space-y-2">
            <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider">
              Day-by-Day Execution
            </h4>
            <div className="space-y-2">
              {summary.daySummaries.map((day) => (
                <div
                  key={day.dayNumber}
                  className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700/80 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2">
                    <Calendar size={13} className="text-slate-400" />
                    <span className="font-extrabold text-slate-900 dark:text-white">Day {day.dayNumber}</span>
                  </div>
                  <div className="flex items-center gap-3 font-bold">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      ✓ {day.completedCount} done
                    </span>
                    {day.skippedCount > 0 && (
                      <span className="text-amber-600 dark:text-amber-400">
                        ✕ {day.skippedCount} skipped
                      </span>
                    )}
                    <span className="text-slate-500 dark:text-slate-400 text-[11px]">
                      Delay: {day.averageDelayMinutes > 0 ? `+${day.averageDelayMinutes}` : day.averageDelayMinutes}m
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Feature 4 Learned Behavioural Pattern */}
          <div className="p-4 bg-gradient-to-br from-indigo-50/80 via-blue-50/50 to-purple-50/60 dark:from-indigo-950/30 dark:via-blue-950/20 dark:to-purple-950/30 rounded-2xl border border-indigo-100 dark:border-indigo-900/40 space-y-2">
            <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
              <Sparkles size={16} />
              <h4 className="text-xs font-black uppercase tracking-wider">
                Learned Behavioral Travel Patterns
              </h4>
              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                behavior.isStable
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
              }`}>
                {behavior.isStable ? 'Pattern Active' : 'Early Observation'}
              </span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 font-medium leading-relaxed">
              {behavior.summaryText}
            </p>
            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              {behavior.isStable
                ? `Based on ${behavior.observationCount} recorded activities. This personal timing context is incorporated into future AI itinerary plans.`
                : `A minimum of 3 recorded observations is required before applying strong behavioural pacing.`}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
          <button
            onClick={onClose}
            className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 rounded-xl font-bold text-xs transition-colors shadow-xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default TripExecutionSummaryModal;
