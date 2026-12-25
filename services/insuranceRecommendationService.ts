/**
 * GoTrip AI — Deterministic AI Travel Insurance Recommendation Engine
 *
 * Evaluates normalized TravelInsuranceQuote objects using transparent weighted
 * scoring (0–100) prioritizing adequate medical/evacuation/cancellation coverage
 * before price. Never fabricates coverage details or Gemini-invented scores.
 */

import { TravelInsuranceQuote } from './travelInsuranceService';

export const INSURANCE_RECOMMENDATION_WEIGHTS = {
  medicalEmergency: 30,
  emergencyEvacuation: 20,
  tripCancellation: 15,
  baggageLoss: 10,
  flightDelay: 10,
  affordability: 10,
  exclusionsAndDeductible: 5,
} as const;

export interface RankedInsuranceQuote {
  quote: TravelInsuranceQuote;
  score: number;
  reasons: string[];
  limitations: string[];
  availableWeightTotal: number;
}

export interface InsuranceRecommendationResult {
  rankedQuotes: RankedInsuranceQuote[];
  recommendedQuote: RankedInsuranceQuote | null;
}

export function rankInsuranceQuotes(
  quotes: TravelInsuranceQuote[],
  tripDays: number
): InsuranceRecommendationResult {
  if (!Array.isArray(quotes) || quotes.length === 0) {
    return { rankedQuotes: [], recommendedQuote: null };
  }

  const maxPremium = Math.max(...quotes.map((q) => q.premiumAmount || 0), 1);
  const rankedQuotes: RankedInsuranceQuote[] = [];

  for (const quote of quotes) {
    const c = quote.coverage;
    let weightedSum = 0;
    let availableWeightTotal = 0;
    const reasons: string[] = [];
    const limitations: string[] = [];

    const addFactor = (weight: number, score: number | null, reason?: string) => {
      if (score === null) return;
      weightedSum += score * weight;
      availableWeightTotal += weight;
      if (reason) reasons.push(reason);
    };

    // 1. Medical Emergency (30)
    if (typeof c.medicalEmergency === 'number' && c.medicalEmergency > 0) {
      const s = c.medicalEmergency >= 100000 ? 100 : c.medicalEmergency >= 50000 ? 80 : 55;
      addFactor(
        INSURANCE_RECOMMENDATION_WEIGHTS.medicalEmergency,
        s,
        `Medical emergency coverage up to ${quote.currency} ${c.medicalEmergency.toLocaleString()}.`
      );
    } else {
      limitations.push('Medical emergency limit not provided.');
    }

    // 2. Emergency Evacuation (20)
    if (typeof c.emergencyEvacuation === 'number' && c.emergencyEvacuation > 0) {
      const s = c.emergencyEvacuation >= 100000 ? 100 : c.emergencyEvacuation >= 50000 ? 80 : 55;
      addFactor(
        INSURANCE_RECOMMENDATION_WEIGHTS.emergencyEvacuation,
        s,
        `Emergency evacuation coverage included.`
      );
    } else {
      limitations.push('Emergency evacuation coverage not specified.');
    }

    // 3. Trip Cancellation (15)
    if (typeof c.tripCancellation === 'number' && c.tripCancellation > 0) {
      const s = c.tripCancellation >= 5000 ? 100 : c.tripCancellation >= 2000 ? 80 : 60;
      addFactor(
        INSURANCE_RECOMMENDATION_WEIGHTS.tripCancellation,
        s,
        `Includes trip cancellation protection.`
      );
    } else {
      limitations.push('Trip cancellation coverage not provided.');
    }

    // 4. Baggage Loss (10)
    if (typeof c.baggageLoss === 'number' && c.baggageLoss > 0) {
      const s = c.baggageLoss >= 1500 ? 100 : 75;
      addFactor(
        INSURANCE_RECOMMENDATION_WEIGHTS.baggageLoss,
        s,
        `Covers baggage loss/delay.`
      );
    }

    // 5. Flight Delay (10)
    if (typeof c.flightDelay === 'number' && c.flightDelay > 0) {
      addFactor(INSURANCE_RECOMMENDATION_WEIGHTS.flightDelay, 85, 'Flight delay protection included.');
    }

    // 6. Affordability relative to available quotes (10)
    if (quote.premiumAmount > 0) {
      const ratio = quote.premiumAmount / maxPremium;
      const s = Math.round(100 - ratio * 45);
      addFactor(INSURANCE_RECOMMENDATION_WEIGHTS.affordability, Math.max(40, s));
    }

    // 7. Deductible & exclusions (5)
    if (typeof c.deductible === 'number') {
      const s = c.deductible === 0 ? 100 : c.deductible <= 250 ? 75 : 50;
      addFactor(INSURANCE_RECOMMENDATION_WEIGHTS.exclusionsAndDeductible, s);
      if (c.deductible > 0) {
        limitations.push(`Deductible applies: ${quote.currency} ${c.deductible.toLocaleString()}.`);
      }
    }

    if (quote.exclusions.length > 0) {
      limitations.push(...quote.exclusions.slice(0, 2));
    }

    const score =
      availableWeightTotal > 0 ? Math.round(weightedSum / availableWeightTotal) : 0;

    if (tripDays >= 14 && (!c.medicalEmergency || c.medicalEmergency < 50000)) {
      limitations.push('Extended trips benefit from higher medical coverage limits.');
    }

    rankedQuotes.push({
      quote,
      score,
      reasons,
      limitations,
      availableWeightTotal,
    });
  }

  rankedQuotes.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.quote.premiumAmount - b.quote.premiumAmount;
  });

  return {
    rankedQuotes,
    recommendedQuote: rankedQuotes[0] || null,
  };
}
