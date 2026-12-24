import React, { useState, useEffect, useMemo } from 'react';
import {
  Wallet,
  AlertTriangle,
  CheckCircle2,
  Info,
  ChevronDown,
  ChevronUp,
  Lightbulb,
} from 'lucide-react';
import { DailyItinerary, FlightOffer } from '../types';
import {
  BudgetEstimationOverrides,
  SelectedHotelBudgetRate,
  calculateTripBudgetBreakdown,
} from '../services/budgetService';
import {
  ExchangeRateTable,
  formatExactCurrency,
  getExchangeRates,
} from '../services/currencyService';
import { buildBudgetExplanation } from '../services/explanationService';
import { ExplanationModal } from './ExplanationModal';

interface BudgetBreakdownCardProps {
  targetCurrency: string;
  plannedBudget?: number;
  tripDays: number;
  travelers: number;
  itinerary: DailyItinerary[];
  selectedFlightOffer?: FlightOffer | null;
  selectedHotelRate?: SelectedHotelBudgetRate | null;
  estimatedHotelPerNight?: { amount: number; currency: string } | null;
  /** Reports the single authoritative live estimated total so headers/summaries stay in sync */
  onTotalCostChange?: (total: number, currency: string) => void;
}

export const BudgetBreakdownCard: React.FC<BudgetBreakdownCardProps> = ({
  targetCurrency,
  plannedBudget,
  tripDays,
  travelers,
  itinerary,
  selectedFlightOffer,
  selectedHotelRate,
  estimatedHotelPerNight,
  onTotalCostChange,
}) => {
  const [fxTables, setFxTables] = useState<Record<string, ExchangeRateTable | null>>({});
  const [expanded, setExpanded] = useState<boolean>(false);
  const [showBudgetExplanation, setShowBudgetExplanation] = useState<boolean>(false);
  const [foodInput, setFoodInput] = useState<string>('');
  const [transportInput, setTransportInput] = useState<string>('');
  const [miscInput, setMiscInput] = useState<string>('');

  const activeCurrency = (targetCurrency || 'INR').trim().toUpperCase();

  // Fetch live FX rates for any distinct provider currencies present
  useEffect(() => {
    const sources = new Set<string>();
    if (selectedFlightOffer?.currency) {
      sources.add(selectedFlightOffer.currency.trim().toUpperCase());
    }
    if (selectedHotelRate?.rate?.currency) {
      sources.add(selectedHotelRate.rate.currency.trim().toUpperCase());
    }
    if (estimatedHotelPerNight?.currency) {
      sources.add(estimatedHotelPerNight.currency.trim().toUpperCase());
    }

    let cancelled = false;
    sources.forEach((src) => {
      if (src === activeCurrency) return;
      if (src in fxTables && fxTables[src] !== undefined) return;
      getExchangeRates(src).then((table) => {
        if (cancelled) return;
        setFxTables((prev) => ({ ...prev, [src]: table }));
      });
    });

    return () => {
      cancelled = true;
    };
  }, [selectedFlightOffer, selectedHotelRate, estimatedHotelPerNight, activeCurrency, fxTables]);

  const overrides: BudgetEstimationOverrides = useMemo(() => {
    const parseOpt = (val: string): number | undefined => {
      const trimmed = val.trim();
      if (!trimmed) return undefined;
      const num = Number(trimmed);
      return Number.isFinite(num) && num >= 0 ? num : undefined;
    };
    return {
      foodTotal: parseOpt(foodInput),
      transportTotal: parseOpt(transportInput),
      miscTotal: parseOpt(miscInput),
    };
  }, [foodInput, transportInput, miscInput]);

  const breakdown = useMemo(
    () =>
      calculateTripBudgetBreakdown({
        targetCurrency: activeCurrency,
        plannedBudget,
        tripDays,
        travelers,
        itinerary,
        selectedFlightOffer,
        selectedHotelRate,
        estimatedHotelPerNight,
        fxTables,
        overrides,
      }),
    [
      activeCurrency,
      plannedBudget,
      tripDays,
      travelers,
      itinerary,
      selectedFlightOffer,
      selectedHotelRate,
      estimatedHotelPerNight,
      fxTables,
      overrides,
    ]
  );

  // Sync live calculated total back to SmartPlan header/sidebar/confirmation so numbers always match
  useEffect(() => {
    if (onTotalCostChange && Number.isFinite(breakdown.totalEstimatedCost)) {
      onTotalCostChange(breakdown.totalEstimatedCost, breakdown.currency);
    }
  }, [breakdown.totalEstimatedCost, breakdown.currency, onTotalCostChange]);

  const statusMeta =
    breakdown.healthStatus === 'over_budget'
      ? {
          label: 'Over Budget',
          bg: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300',
          bar: 'bg-red-500',
        }
      : breakdown.healthStatus === 'near_limit'
      ? {
          label: 'Near Budget Limit',
          bg: 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300',
          bar: 'bg-amber-500',
        }
      : breakdown.healthStatus === 'within_budget'
      ? {
          label: 'Within Budget',
          bg: 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300',
          bar: 'bg-emerald-500',
        }
      : null;

  return (
    <div className="bg-white dark:bg-slate-800 p-4 rounded-[1.5rem] border border-slate-100 dark:border-slate-700 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wallet className="text-emerald-600 dark:text-emerald-400" size={20} />
          <h3 className="text-base font-black text-slate-900 dark:text-white">
            Budget Breakdown
          </h3>
          {statusMeta && (
            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${statusMeta.bg}`}>
              {statusMeta.label}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((p) => !p)}
          className="text-[11px] font-bold text-[#4F46E5] dark:text-indigo-400 hover:underline flex items-center gap-1"
        >
          {expanded ? 'Hide Details' : 'View Details'}
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-700">
          <p className="text-[9px] font-black text-gray-400 uppercase">Est. Total</p>
          <p className="text-base font-black text-slate-900 dark:text-white mt-0.5">
            {formatExactCurrency(breakdown.totalEstimatedCost, breakdown.currency)}
          </p>
        </div>

        {breakdown.plannedBudget !== null && (
          <div className="p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-700">
            <p className="text-[9px] font-black text-gray-400 uppercase">Planned Budget</p>
            <p className="text-base font-black text-slate-900 dark:text-white mt-0.5">
              {formatExactCurrency(breakdown.plannedBudget, breakdown.currency)}
            </p>
          </div>
        )}

        {breakdown.remainingBudget !== null && (
          <div className="p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-700 col-span-2 sm:col-span-1">
            <p className="text-[9px] font-black text-gray-400 uppercase">
              {breakdown.remainingBudget >= 0 ? 'Remaining' : 'Overrun'}
            </p>
            <p
              className={`text-base font-black mt-0.5 ${
                breakdown.remainingBudget >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatExactCurrency(Math.abs(breakdown.remainingBudget), breakdown.currency)}
            </p>
          </div>
        )}
      </div>

      {/* Utilization bar */}
      {breakdown.utilizationPercent !== null && statusMeta && (
        <div className="space-y-1">
          <div className="flex justify-between text-[10px] font-bold text-gray-500 dark:text-gray-400">
            <span>Budget Utilization</span>
            <span>{breakdown.utilizationPercent}%</span>
          </div>
          <div className="h-2 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${statusMeta.bar}`}
              style={{ width: `${Math.min(100, Math.max(0, breakdown.utilizationPercent))}%` }}
            />
          </div>
        </div>
      )}

      {/* Unconvertible FX warning */}
      {breakdown.hasUnconvertibleItems && (
        <div className="p-2.5 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>
            Some provider prices could not be converted to {breakdown.currency} and are excluded from the total.
          </span>
        </div>
      )}

      {/* Expanded category list & customizable estimates */}
      {expanded && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {breakdown.categories.map((cat) => (
              <div
                key={cat.id}
                className="p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-700 space-y-1"
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-900 dark:text-white">{cat.label}</p>
                    <span className="inline-block text-[9px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
                      {cat.sourceLabel}
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-black text-slate-900 dark:text-white">
                      {cat.amount !== null
                        ? formatExactCurrency(cat.amount, cat.currency)
                        : cat.status === 'conversion_unavailable' && cat.originalAmount !== null && cat.originalCurrency
                        ? formatExactCurrency(cat.originalAmount, cat.originalCurrency)
                        : '—'}
                    </p>
                    {cat.isConverted && cat.originalAmount !== null && cat.originalCurrency && (
                      <p className="text-[9px] text-slate-500 dark:text-slate-400">
                        Orig: {formatExactCurrency(cat.originalAmount, cat.originalCurrency)}
                      </p>
                    )}
                  </div>
                </div>
                <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-snug">
                  {cat.explanation}
                </p>
              </div>
            ))}
          </div>

          {/* Optional user-adjustable estimates */}
          <div className="p-3 bg-indigo-50/50 dark:bg-indigo-950/20 rounded-xl border border-indigo-100 dark:border-indigo-900/40 space-y-2">
            <p className="text-[10px] font-black text-indigo-700 dark:text-indigo-300 uppercase tracking-wider flex items-center gap-1">
              <Info size={12} /> Customize Estimated Expenses ({activeCurrency})
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[9px] font-bold text-gray-500 mb-0.5">Food</label>
                <input
                  type="number"
                  min={0}
                  value={foodInput}
                  onChange={(e) => setFoodInput(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-2 py-1 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[9px] font-bold text-gray-500 mb-0.5">Transport</label>
                <input
                  type="number"
                  min={0}
                  value={transportInput}
                  onChange={(e) => setTransportInput(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-2 py-1 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[9px] font-bold text-gray-500 mb-0.5">Misc</label>
                <input
                  type="number"
                  min={0}
                  value={miscInput}
                  onChange={(e) => setMiscInput(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-2 py-1 text-xs font-bold bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Grounded affordable alternatives when near/over budget */}
          {breakdown.affordableAlternatives.length > 0 && (
            <div className="p-3 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-800/50 space-y-1.5">
              <p className="text-[10px] font-black text-amber-800 dark:text-amber-300 uppercase tracking-wider flex items-center gap-1">
                <Lightbulb size={12} /> Ways to Reduce Cost
              </p>
              {breakdown.affordableAlternatives.map((alt, idx) => (
                <p key={idx} className="text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
                  <strong>{alt.title}:</strong> {alt.reason}
                </p>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 text-[10px] text-gray-400">
              <CheckCircle2 size={11} className="text-emerald-500 shrink-0" />
              <span>Test API flight/hotel prices are estimates only, not confirmed bookings.</span>
            </div>
            <button
              type="button"
              onClick={() => setShowBudgetExplanation(true)}
              className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
            >
              Why this budget?
            </button>
          </div>
        </div>
      )}

      <ExplanationModal
        isOpen={showBudgetExplanation}
        onClose={() => setShowBudgetExplanation(false)}
        title="Why this budget estimate?"
        itemName={`Trip Budget (${activeCurrency})`}
        itemIcon="travel"
        explanation={buildBudgetExplanation(breakdown)}
      />
    </div>
  );
};
