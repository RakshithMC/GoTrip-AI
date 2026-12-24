import React, { useState } from 'react';
import { ShieldCheck, Loader2, AlertCircle, CheckCircle2, X, Activity } from 'lucide-react';
import { supabase } from '../services/supabaseClient';

interface HotelbedsMtlsTestResult {
  connectionStatus?: string;
  runtimeSupportsCreateHttpClient?: boolean;
  clientOptionMode?: string | null;
  mtlsSucceeded?: boolean;
  httpStatus?: number | null;
  sanitizedProviderResponse?: unknown;
  message?: string;
}

/**
 * TEMPORARY DIAGNOSTIC INTERFACE
 * Verifies whether the deployed Supabase Edge Runtime supports mTLS
 * against the Hotelbeds APItude test endpoint.
 * Not a production hotel-search feature. Safe to remove after verification.
 */
export const HotelbedsMtlsTestPanel: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<HotelbedsMtlsTestResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleRunTest = async () => {
    setLoading(true);
    setErrorMessage(null);
    setResult(null);

    try {
      const { data, error } = await supabase.functions.invoke('hotelbeds-mtls-test');

      if (error) {
        let details = error.message || 'Edge Function invocation failed.';
        const ctx = (error as any)?.context;
        if (ctx && typeof ctx.clone === 'function') {
          try {
            const parsed = await ctx.clone().json();
            if (parsed && typeof parsed === 'object') {
              if ('connectionStatus' in parsed || 'runtimeSupportsCreateHttpClient' in parsed) {
                setResult(parsed as HotelbedsMtlsTestResult);
                return;
              }
              if (parsed.error?.message) {
                details = String(parsed.error.message);
              }
            }
          } catch {
            // Keep generic error message without logging sensitive context
          }
        }
        setErrorMessage(details);
        return;
      }

      if (!data || typeof data !== 'object') {
        setErrorMessage('Received an empty or unexpected diagnostic response.');
        return;
      }

      setResult(data as HotelbedsMtlsTestResult);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to run Hotelbeds mTLS diagnostic test.');
    } finally {
      setLoading(false);
    }
  };

  const formatFieldValue = (value: unknown): string => {
    if (value === null || value === undefined) return 'null';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'object') {
      try {
        return JSON.stringify(value, null, 2);
      } catch {
        return '[unserializable object]';
      }
    }
    return String(value);
  };

  return (
    <div className="fixed bottom-20 left-4 md:bottom-6 md:left-6 z-50">
      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-full shadow-lg border border-slate-700 text-xs font-bold flex items-center gap-2 transition-all active:scale-95"
          title="Temporary diagnostic tool (not a production hotel-search feature)"
        >
          <ShieldCheck size={15} className="text-emerald-400" />
          <span>Test Hotelbeds mTLS</span>
        </button>
      ) : (
        <div className="w-[340px] max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-amber-200 dark:border-amber-700/60 overflow-hidden">
          <div className="px-4 py-3 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 text-xs font-black uppercase tracking-wider">
                <Activity size={13} />
                <span>Temporary Diagnostic Tool</span>
              </div>
              <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                Hotelbeds mTLS check only — not a production hotel-search feature.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg"
              aria-label="Close diagnostic panel"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <button
              type="button"
              onClick={handleRunTest}
              disabled={loading}
              className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
            >
              {loading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Testing mTLS connection...</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={14} className="text-emerald-400" />
                  <span>Test Hotelbeds mTLS</span>
                </>
              )}
            </button>

            {errorMessage && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span className="break-words">{errorMessage}</span>
              </div>
            )}

            {result && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-2 ${
                  result.mtlsSucceeded
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  {result.mtlsSucceeded ? (
                    <>
                      <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-300">mTLS Check Completed</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle size={15} className="text-amber-600 dark:text-amber-400" />
                      <span className="text-slate-800 dark:text-slate-200">Diagnostic Result</span>
                    </>
                  )}
                </div>

                {result.message && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">{result.message}</p>
                )}

                <dl className="space-y-1.5 text-[11px] font-mono">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">connectionStatus:</dt>
                    <dd className="text-slate-900 dark:text-white font-semibold text-right break-all">
                      {formatFieldValue(result.connectionStatus)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">runtimeSupportsCreateHttpClient:</dt>
                    <dd className="text-slate-900 dark:text-white font-semibold text-right">
                      {formatFieldValue(result.runtimeSupportsCreateHttpClient)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">clientOptionMode:</dt>
                    <dd className="text-slate-900 dark:text-white font-semibold text-right">
                      {formatFieldValue(result.clientOptionMode)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">mtlsSucceeded:</dt>
                    <dd className="text-slate-900 dark:text-white font-semibold text-right">
                      {formatFieldValue(result.mtlsSucceeded)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500 dark:text-slate-400">httpStatus:</dt>
                    <dd className="text-slate-900 dark:text-white font-semibold text-right">
                      {formatFieldValue(result.httpStatus)}
                    </dd>
                  </div>
                  <div className="pt-1 border-t border-slate-200 dark:border-slate-700">
                    <dt className="text-slate-500 dark:text-slate-400 mb-1">sanitizedProviderResponse:</dt>
                    <dd className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-all max-h-36 overflow-y-auto">
                      {formatFieldValue(result.sanitizedProviderResponse)}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
