/**
 * GoTrip AI — Travel Insurance Section Card
 *
 * Visually consistent with FlightSummaryCard and HotelAvailabilityCard.
 * Auto-populates destination, dates, travelers, and duration from the active trip.
 * Never fabricates live quotes when no licensed insurance provider API is configured.
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  ShieldCheck,
  Loader2,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Users,
  Search,
  ExternalLink,
  Info,
} from 'lucide-react';
import {
  TravelInsuranceQuote,
  TravelInsuranceSearchResponse,
  searchTravelInsuranceQuotes,
} from '../services/travelInsuranceService';
import {
  RankedInsuranceQuote,
  rankInsuranceQuotes,
} from '../services/insuranceRecommendationService';
import { formatExactCurrency } from '../services/currencyService';

interface TravelInsuranceCardProps {
  destinationName: string;
  destinationCountry?: string;
  departureDate: string;
  returnDate: string;
  travelers: number;
  tripTheme?: string;
  targetCurrency?: string;
  selectedQuote?: TravelInsuranceQuote | null;
  onSelectQuote?: (quote: TravelInsuranceQuote | null) => void;
}

export const TravelInsuranceCard: React.FC<TravelInsuranceCardProps> = ({
  destinationName,
  destinationCountry,
  departureDate,
  returnDate,
  travelers,
  tripTheme,
  targetCurrency = 'INR',
  selectedQuote,
  onSelectQuote,
}) => {
  const [autoSelectEnabled, setAutoSelectEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<TravelInsuranceSearchResponse | null>(null);
  const [travelerAgesText, setTravelerAgesText] = useState('');
  const [showCompare, setShowCompare] = useState(false);
  const [detailsQuote, setDetailsQuote] = useState<TravelInsuranceQuote | null>(null);

  const tripDays = useMemo(() => {
    if (!departureDate || !returnDate) return 1;
    const diff = Math.round(
      (new Date(returnDate).getTime() - new Date(departureDate).getTime()) /
        (24 * 60 * 60 * 1000)
    );
    return Math.max(1, Number.isFinite(diff) ? diff : 1);
  }, [departureDate, returnDate]);

  const ranking = useMemo(
    () => rankInsuranceQuotes(response?.quotes || [], tripDays),
    [response?.quotes, tripDays]
  );

  // Auto-select top-ranked valid quote when auto-select is enabled
  useEffect(() => {
    if (!autoSelectEnabled || !ranking.recommendedQuote || !onSelectQuote) return;
    if (!selectedQuote) {
      onSelectQuote(ranking.recommendedQuote.quote);
    }
  }, [autoSelectEnabled, ranking.recommendedQuote, selectedQuote, onSelectQuote]);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoading(true);
    try {
      const ages = travelerAgesText
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 120);

      const res = await searchTravelInsuranceQuotes({
        destinationCountry: destinationCountry || destinationName,
        destinationName,
        departureDate,
        returnDate,
        travelers,
        ...(ages.length > 0 ? { travelerAges: ages } : {}),
        tripTheme,
      });
      setResponse(res);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-6 py-6 pb-24 space-y-4">
      {/* Header & Controls */}
      <div className="bg-white dark:bg-slate-800 p-4 md:p-5 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-50 dark:bg-indigo-900/30 rounded-xl text-indigo-600 dark:text-indigo-400">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                  Travel Insurance for {destinationName || 'Your Trip'}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                  Provider Adapter Ready
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                AI Selection recommends coverage options only — never purchases or activates a policy.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200">
              <Sparkles size={13} className="text-indigo-600 dark:text-indigo-400" />
              AI Insurance Selection: {autoSelectEnabled ? 'ON' : 'OFF'}
            </span>
            <button
              type="button"
              onClick={() => setAutoSelectEnabled((v) => !v)}
              className="px-3 py-1.5 rounded-xl text-[11px] font-bold border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              {autoSelectEnabled ? 'Pause Auto-Select' : 'Enable Auto-Select'}
            </button>
            {ranking.rankedQuotes.length > 1 && (
              <button
                type="button"
                onClick={() => setShowCompare((v) => !v)}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300"
              >
                {showCompare ? 'Hide Comparison' : 'Compare Policies'}
              </button>
            )}
          </div>
        </div>

        {/* Auto-populated Trip Context */}
        <div className="flex flex-wrap gap-3 text-[11px] font-bold text-slate-600 dark:text-slate-300 pt-1">
          <span className="inline-flex items-center gap-1">
            <Calendar size={13} className="text-indigo-500" />
            {departureDate || 'No departure'} → {returnDate || 'No return'} ({tripDays} day{tripDays > 1 ? 's' : ''})
          </span>
          <span className="inline-flex items-center gap-1">
            <Users size={13} className="text-indigo-500" />
            {travelers} traveler{travelers > 1 ? 's' : ''}
          </span>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100 dark:border-slate-700">
          <input
            type="text"
            value={travelerAgesText}
            onChange={(e) => setTravelerAgesText(e.target.value)}
            placeholder="Optional traveler ages (e.g. 28, 30)"
            className="flex-1 px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 bg-[#4F46E5] hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shrink-0"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
            <span>Check Insurance Quotes</span>
          </button>
        </form>
      </div>

      {/* Loading State */}
      {loading && (
        <div className="py-12 flex flex-col items-center gap-2 text-center">
          <Loader2 size={28} className="text-indigo-600 animate-spin" />
          <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
            Checking connected travel insurance providers...
          </p>
        </div>
      )}

      {/* Honest Empty / Provider-Not-Configured State */}
      {!loading && (!response || response.quotes.length === 0) && (
        <div className="p-6 md:p-8 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200/80 dark:border-slate-700 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
            {response?.providerStatus === 'error' ? <AlertTriangle size={24} /> : <Info size={24} />}
          </div>
          <h3 className="text-base font-black text-slate-900 dark:text-white">
            {response?.providerStatus === 'error'
              ? 'Unable to Load Insurance Quotes'
              : 'No Live Insurance Provider Connected Yet'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto leading-relaxed">
            {response?.message ||
              'GoTrip AI uses a provider-independent insurance adapter architecture. Click "Check Insurance Quotes" to query the server-side travel-insurance-search Edge Function. No fabricated live premiums or policies are displayed.'}
          </p>
          <p className="text-[10px] font-semibold text-slate-400 dark:text-slate-500">
            Compatible provider onboarding targets: XCover / CoverGenius, Battleface, Allianz, Tata AIG, HDFC ERGO, ICICI Lombard, Acko, Digit.
          </p>
        </div>
      )}

      {/* Comparison Table */}
      {!loading && showCompare && ranking.rankedQuotes.length > 1 && (
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-700 text-[10px] font-black uppercase text-slate-400">
                <th className="py-2 pr-3">Policy</th>
                <th className="py-2 px-3">Score</th>
                <th className="py-2 px-3">Premium</th>
                <th className="py-2 px-3">Medical</th>
                <th className="py-2 px-3">Cancellation</th>
                <th className="py-2 px-3">Baggage</th>
                <th className="py-2 pl-3">Deductible</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {ranking.rankedQuotes.map((r) => (
                <tr key={r.quote.id}>
                  <td className="py-2.5 pr-3 font-bold text-slate-900 dark:text-white">{r.quote.planName}</td>
                  <td className="py-2.5 px-3 font-black text-indigo-600">{r.score}/100</td>
                  <td className="py-2.5 px-3 font-bold">{formatExactCurrency(r.quote.premiumAmount, r.quote.currency)}</td>
                  <td className="py-2.5 px-3">{r.quote.coverage.medicalEmergency !== null ? formatExactCurrency(r.quote.coverage.medicalEmergency, r.quote.currency) : 'Unavailable'}</td>
                  <td className="py-2.5 px-3">{r.quote.coverage.tripCancellation !== null ? formatExactCurrency(r.quote.coverage.tripCancellation, r.quote.currency) : 'Unavailable'}</td>
                  <td className="py-2.5 px-3">{r.quote.coverage.baggageLoss !== null ? formatExactCurrency(r.quote.coverage.baggageLoss, r.quote.currency) : 'Unavailable'}</td>
                  <td className="py-2.5 pl-3">{r.quote.coverage.deductible !== null ? formatExactCurrency(r.quote.coverage.deductible, r.quote.currency) : 'Unavailable'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Ranked Policy Cards */}
      {!loading && ranking.rankedQuotes.length > 0 && (
        <div className="space-y-4">
          {ranking.rankedQuotes.map((ranked: RankedInsuranceQuote, idx: number) => {
            const q = ranked.quote;
            const isRecommended = idx === 0;
            const isSelected = selectedQuote?.id === q.id;
            return (
              <div
                key={q.id}
                className={`bg-white dark:bg-slate-800 rounded-3xl border shadow-xs overflow-hidden ${
                  isSelected
                    ? 'border-[#4F46E5] ring-2 ring-indigo-500/20'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                {(isRecommended || isSelected) && (
                  <div className="px-4 py-2 bg-indigo-50/80 dark:bg-indigo-950/40 border-b border-indigo-100 dark:border-indigo-900 flex flex-wrap items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider">
                    <div className="flex items-center gap-2">
                      {isRecommended && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#4F46E5] text-white">
                          AI Recommended for You
                        </span>
                      )}
                      {isSelected && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          Selected for Your Trip
                        </span>
                      )}
                      <span className="text-indigo-700 dark:text-indigo-300">
                        Match Score: {ranked.score}/100
                      </span>
                    </div>
                    {q.isTestData && <span className="text-amber-600">Test / Demo Data</span>}
                  </div>
                )}

                <div className="p-4 md:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-black uppercase text-slate-400">{q.providerName}</p>
                      <h3 className="text-lg font-black text-slate-900 dark:text-white">{q.planName}</h3>
                    </div>
                    <div className="text-right">
                      <p className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
                        {formatExactCurrency(q.premiumAmount, q.currency)}
                      </p>
                      <p className="text-[10px] text-slate-400">Total premium ({travelers} pax)</p>
                    </div>
                  </div>

                  {ranked.reasons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {ranked.reasons.map((r, rIdx) => (
                        <span key={rIdx} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          <CheckCircle2 size={10} className="text-emerald-500" /> {r}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDetailsQuote(detailsQuote?.id === q.id ? null : q)}
                      className="px-3 py-2 rounded-xl text-[11px] font-bold border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200"
                    >
                      {detailsQuote?.id === q.id ? 'Hide Policy Details' : 'View Policy Details'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectQuote && onSelectQuote(isSelected ? null : q)}
                      className={`px-4 py-2 rounded-xl text-xs font-black ${
                        isSelected
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#4F46E5] hover:bg-indigo-700 text-white'
                      }`}
                    >
                      {isSelected ? 'Selected (Click to Remove)' : 'Select This Insurance'}
                    </button>
                  </div>

                  {detailsQuote?.id === q.id && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-700 text-xs space-y-2">
                      {ranked.limitations.length > 0 && (
                        <div>
                          <p className="font-black text-amber-700 dark:text-amber-400 text-[10px] uppercase mb-1">
                            Important Exclusions &amp; Limitations
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                            {ranked.limitations.map((lim, lIdx) => (
                              <li key={lIdx}>{lim}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {q.policyDocumentUrl && (
                        <a
                          href={q.policyDocumentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-600 font-bold hover:underline"
                        >
                          Policy Document <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
