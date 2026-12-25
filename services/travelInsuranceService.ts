/**
 * GoTrip AI — Provider-Independent Travel Insurance Service
 *
 * Defines normalized quote types, provider adapter interface, and a secure
 * Supabase Edge Function entry point (`travel-insurance-search`).
 *
 * HONESTY & SECURITY RULES:
 * - Zero fabricated or hardcoded live insurance quotes.
 * - All external provider credentials must remain strictly server-side inside
 *   a Supabase Edge Function.
 * - Until a real licensed provider/aggregator (e.g., XCover/CoverGenius,
 *   Battleface, Allianz, Tata AIG, HDFC ERGO, ICICI Lombard, Acko, Digit) is
 *   onboarded and credentials are configured, this service honestly reports
 *   `PROVIDER_NOT_CONFIGURED`.
 */

import { supabase } from './supabaseClient';

export interface InsuranceCoverageLimits {
  medicalEmergency: number | null;
  emergencyEvacuation: number | null;
  baggageLoss: number | null;
  tripCancellation: number | null;
  flightDelay: number | null;
  personalLiability: number | null;
  deductible: number | null;
}

export interface TravelInsuranceQuote {
  id: string;
  providerName: string;
  planName: string;
  premiumAmount: number;
  currency: string;
  coverage: InsuranceCoverageLimits;
  exclusions: string[];
  additionalBenefits: string[];
  policyDocumentUrl?: string | null;
  /** Clearly distinguishes live provider quotes from sandbox/demo data */
  isTestData: boolean;
  sourceLabel: string;
  rawExpiresAt?: string | null;
}

export interface TravelInsuranceSearchRequest {
  destinationCountry: string;
  destinationName: string;
  departureDate: string; // YYYY-MM-DD
  returnDate: string; // YYYY-MM-DD
  travelers: number;
  travelerAges?: number[];
  tripTheme?: string;
}

export interface TravelInsuranceSearchResponse {
  quotes: TravelInsuranceQuote[];
  providerStatus: 'connected' | 'not_configured' | 'error';
  message: string;
  fetchedAt: string;
}

export interface InsuranceProviderAdapter {
  providerId: string;
  displayName: string;
  searchQuotes(req: TravelInsuranceSearchRequest): Promise<TravelInsuranceSearchResponse>;
}

/**
 * Default adapter invoking a future authenticated Supabase Edge Function:
 * `travel-insurance-search`. Never fabricates fake live quotes on failure or 404.
 */
export const supabaseInsuranceAdapter: InsuranceProviderAdapter = {
  providerId: 'supabase-edge-travel-insurance',
  displayName: 'GoTrip Insurance Gateway',
  async searchQuotes(req: TravelInsuranceSearchRequest): Promise<TravelInsuranceSearchResponse> {
    const fetchedAt = new Date().toISOString();
    try {
      const { data, error } = await supabase.functions.invoke('travel-insurance-search', {
        body: req,
      });

      if (error) {
        const status = (error as any)?.status || (error as any)?.context?.status;
        if (status === 404 || String(error.message || '').toLowerCase().includes('not found')) {
          return {
            quotes: [],
            providerStatus: 'not_configured',
            message:
              'Live travel insurance quotes are not yet connected. Configure a licensed provider API (e.g., XCover/CoverGenius, Tata AIG, HDFC ERGO, ICICI Lombard, Acko, or Allianz) via the travel-insurance-search Edge Function to enable real-time quotes.',
            fetchedAt,
          };
        }
        return {
          quotes: [],
          providerStatus: 'error',
          message: error.message || 'Unable to load travel insurance quotes right now.',
          fetchedAt,
        };
      }

      if (data && Array.isArray(data.quotes)) {
        return {
          quotes: data.quotes as TravelInsuranceQuote[],
          providerStatus: 'connected',
          message: data.quotes.length > 0 ? 'Live quotes retrieved.' : 'No policies available for these trip details.',
          fetchedAt: data.fetchedAt || fetchedAt,
        };
      }

      return {
        quotes: [],
        providerStatus: 'not_configured',
        message: 'No live travel insurance provider is currently configured.',
        fetchedAt,
      };
    } catch {
      return {
        quotes: [],
        providerStatus: 'not_configured',
        message:
          'Travel insurance provider gateway is not yet deployed. No fabricated quotes are displayed.',
        fetchedAt,
      };
    }
  },
};

export async function searchTravelInsuranceQuotes(
  req: TravelInsuranceSearchRequest
): Promise<TravelInsuranceSearchResponse> {
  return supabaseInsuranceAdapter.searchQuotes(req);
}
