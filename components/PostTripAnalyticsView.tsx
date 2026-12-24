/**
 * GoTrip AI — Post-Trip Learning Analytics Dashboard (Stage 3)
 *
 * Clean, responsive, Tailwind-based analytics dashboard consuming
 * deterministic metrics from `postTripAnalyticsService.ts`.
 * Zero fabricated stats, zero external charting dependencies.
 */

import React, { useMemo } from 'react';
import { BarChart3, CheckCircle2, Clock, Compass, Info, Sparkles, TrendingUp, Wallet } from 'lucide-react';
import { DreamTripResult } from '../types';
import { computePostTripAnalytics } from '../services/postTripAnalyticsService';
import { formatCurrency } from '../services/data';

interface PostTripAnalyticsViewProps {
  trips: DreamTripResult[];
  currency: string;
}

export const PostTripAnalyticsView: React.FC<PostTripAnalyticsViewProps> = ({
  trips,
  currency,
}) => {
  const stats = useMemo(() => computePostTripAnalytics(trips), [trips]);

  return (
    <div className="space-y-5 animate-fade-in">
      {/* 1. Travel Overview KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Confirmed Trips', value: stats.totalTrips, icon: Compass },
          { label: 'Destinations', value: stats.uniqueDestinations, icon: TrendingUp },
          { label: 'Travel Days', value: stats.totalTravelDays, icon: Clock },
          { label: 'Planned Stops', value: stats.activitiesPlanned, icon: BarChart3 },
          { label: 'Completed', value: stats.activitiesCompleted, icon: CheckCircle2 },
          { label: 'Skipped', value: stats.activitiesSkipped, icon: Info },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-xs space-y-1"
          >
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-[10px] font-black uppercase tracking-wider">{kpi.label}</span>
              <kpi.icon size={14} className="text-indigo-500" />
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-white">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* 2. Execution & Pace Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Itinerary Performance */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-xs space-y-4">
          <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
            <BarChart3 size={16} className="text-indigo-500" /> Itinerary Performance
          </h3>

          {stats.activitiesWithExecution === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No execution records recorded yet. Missing records are never treated as skipped activities.
            </p>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-slate-600 dark:text-slate-300">Completion Rate</span>
                  <span className="text-emerald-600 dark:text-emerald-400">{stats.completionRatePercent}%</span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all"
                    style={{ width: `${stats.completionRatePercent || 0}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-slate-600 dark:text-slate-300">Skipped / Not Visited</span>
                  <span className="text-amber-600 dark:text-amber-400">{stats.skippedRatePercent}%</span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full transition-all"
                    style={{ width: `${stats.skippedRatePercent || 0}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 text-center text-[11px]">
                <div className="p-2 bg-slate-50 dark:bg-slate-900 rounded-xl">
                  <p className="font-black text-slate-900 dark:text-white">{stats.completedOnTime}</p>
                  <p className="text-slate-500">On Time</p>
                </div>
                <div className="p-2 bg-slate-50 dark:bg-slate-900 rounded-xl">
                  <p className="font-black text-amber-600">{stats.startedLate}</p>
                  <p className="text-slate-500">Started Late</p>
                </div>
                <div className="p-2 bg-slate-50 dark:bg-slate-900 rounded-xl">
                  <p className="font-black text-indigo-600">{stats.tookLongerThanPlanned}</p>
                  <p className="text-slate-500">Longer Visits</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Travel Pace & Budget Summary */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-xs space-y-2">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
              <Compass size={16} className="text-emerald-500" /> Travel Pace Analysis
            </h3>
            <p className="text-lg font-black text-slate-900 dark:text-white">{stats.travelPace}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{stats.travelPaceExplanation}</p>
          </div>

          <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-xs space-y-2">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
              <Wallet size={16} className="text-blue-500" /> Spending Insights
            </h3>
            <div className="flex flex-wrap gap-6 text-xs">
              <div>
                <p className="text-slate-400 uppercase font-bold text-[10px]">Estimated Totals</p>
                <p className="text-base font-black text-slate-900 dark:text-white">
                  {stats.totalEstimatedBudget > 0 ? formatCurrency(stats.totalEstimatedBudget, currency) : '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-400 uppercase font-bold text-[10px]">Actual Recorded</p>
                <p className="text-base font-black text-slate-500 dark:text-slate-400">
                  Unavailable
                </p>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Estimated trip budgets and test API offers are never treated as completed actual spending.
            </p>
          </div>
        </div>
      </div>

      {/* 3. Personal Travel Insights */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-xs space-y-3">
        <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
          <Sparkles size={16} className="text-purple-500" /> Personal Travel Insights
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {stats.insights.map((insight) => (
            <div
              key={insight.id}
              className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700/70 space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  {insight.category}
                </span>
                <span
                  className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                    insight.supported
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {insight.supported ? 'Evidence-backed' : 'Limited data'}
                </span>
              </div>
              <p className="text-xs font-black text-slate-900 dark:text-white">{insight.title}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {insight.description}
              </p>
              <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                {insight.evidenceText}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
