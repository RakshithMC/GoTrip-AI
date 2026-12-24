import React, { useState } from 'react';
import { RefreshCw, Loader2, AlertCircle, CheckCircle2, X, Database, ArrowRight } from 'lucide-react';
import {
  triggerDestinationSync,
  HotelDestinationSyncResult,
} from '../services/hotelDestinationService';

/**
 * TEMPORARY DEVELOPER-ONLY SYNCHRONIZATION PANEL
 * Triggers controlled Hotelbeds destination sync via the existing
 * `triggerDestinationSync()` helper using the logged-in Supabase session.
 * Easy to remove after verification (delete this file + its 2 lines in App.tsx).
 */
export const HotelbedsSyncPanel: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeTarget, setActiveTarget] = useState<'ALL' | 'IN' | 'AE' | null>(null);
  const [result, setResult] = useState<HotelDestinationSyncResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const runSync = async (target: 'ALL' | 'IN' | 'AE', startFrom?: number) => {
    if (loading) return;
    setLoading(true);
    setActiveTarget(target);
    setErrorMessage(null);
    setResult(null);

    try {
      const payload =
        target === 'ALL'
          ? startFrom
            ? { startFrom }
            : {}
          : startFrom
          ? { countryCode: target, startFrom }
          : { countryCode: target };
      const response = await triggerDestinationSync(payload);
      setResult(response);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Destination sync failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-32 left-4 md:bottom-16 md:left-6 z-50">
      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-full shadow-lg border border-slate-700 text-xs font-bold flex items-center gap-2 transition-all active:scale-95"
          title="Temporary developer-only destination sync tool"
        >
          <Database size={14} className="text-amber-400" />
          <span>Sync Hotelbeds Destinations</span>
        </button>
      ) : (
        <div className="w-[340px] max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-amber-200 dark:border-amber-700/60 overflow-hidden">
          <div className="px-4 py-3 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 text-xs font-black uppercase tracking-wider">
                <Database size={13} />
                <span>Temp Dev Tool: Destination Sync</span>
              </div>
              <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                Syncs Hotelbeds destinations into Supabase. Remove after verification.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg"
              aria-label="Close sync panel"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => runSync('ALL')}
              className="w-full py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors shadow-sm"
            >
              {loading && activeTarget === 'ALL' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <RefreshCw size={13} />
              )}
              <span>Sync All Countries (Global)</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => runSync('IN')}
                className="py-2.5 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                {loading && activeTarget === 'IN' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <RefreshCw size={13} />
                )}
                <span>Sync India</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => runSync('AE')}
                className="py-2.5 px-3 bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                {loading && activeTarget === 'AE' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <RefreshCw size={13} />
                )}
                <span>Sync UAE</span>
              </button>
            </div>

            {errorMessage && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span className="break-words">{errorMessage}</span>
              </div>
            )}

            {result && (
              <div className="p-3 rounded-xl border bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 size={15} />
                  <span>Sync Response ({activeTarget === 'ALL' ? 'Global' : activeTarget})</span>
                </div>

                <dl className="space-y-1 text-[11px] font-mono">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">pagesProcessed:</dt>
                    <dd className="font-semibold text-slate-900 dark:text-white">{result.pagesProcessed}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">recordsSynced:</dt>
                    <dd className="font-semibold text-slate-900 dark:text-white">{result.recordsSynced}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">totalReported:</dt>
                    <dd className="font-semibold text-slate-900 dark:text-white">{result.totalReported}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">hasMore:</dt>
                    <dd className="font-semibold text-slate-900 dark:text-white">{String(result.hasMore)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">nextFrom:</dt>
                    <dd className="font-semibold text-slate-900 dark:text-white">
                      {result.nextFrom !== null ? result.nextFrom : 'null'}
                    </dd>
                  </div>
                </dl>

                {result.hasMore && result.nextFrom !== null && activeTarget && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => runSync(activeTarget, result.nextFrom!)}
                    className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <span>Continue from {result.nextFrom}</span>
                    <ArrowRight size={13} />
                  </button>
                )}

                <pre className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[10px] text-slate-800 dark:text-slate-200 overflow-x-auto max-h-40 whitespace-pre-wrap break-all">
                  {JSON.stringify(result, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
