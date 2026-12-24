// Supabase Edge Function: flight-search
// Integrates with the Duffel API v2 (/air/offer_requests) in TEST MODE (or whichever token is configured).
// SECURITY: DUFFEL_ACCESS_TOKEN is read exclusively from server-side environment secrets and never exposed.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// In-memory per-user rate limiting map (User ID -> { count, resetTime })
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const MAX_REQUESTS_PER_WINDOW = 20;
const WINDOW_DURATION_MS = 10 * 60 * 1000;

const IATA_REGEX = /^[A-Z]{3}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_CABIN_CLASSES = new Set(["economy", "premium_economy", "business", "first"]);
const ALLOWED_PASSENGER_TYPES = new Set(["adult", "child", "infant_without_seat"]);
const DUFFEL_OFFER_REQUESTS_URL = "https://api.duffel.com/air/offer_requests";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isValidIsoDate(dateStr: string): boolean {
  if (!DATE_REGEX.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === dateStr;
}

function formatBaggageAllowance(passengerBaggages: any[]): string {
  if (!Array.isArray(passengerBaggages) || passengerBaggages.length === 0) {
    return "Not provided";
  }

  let checked = 0;
  let carryOn = 0;
  for (const bag of passengerBaggages) {
    const qty = typeof bag?.quantity === "number" ? bag.quantity : 0;
    if (bag?.type === "checked") checked += qty;
    if (bag?.type === "carry_on") carryOn += qty;
  }

  const parts: string[] = [];
  if (checked > 0) parts.push(`${checked} checked`);
  if (carryOn > 0) parts.push(`${carryOn} carry-on`);
  return parts.length > 0 ? parts.join(", ") : "No included baggage";
}

function formatFareConditions(conditions: any): string {
  if (!conditions || typeof conditions !== "object") {
    return "Not provided";
  }

  const parts: string[] = [];

  if (conditions.refund_before_departure) {
    if (conditions.refund_before_departure.allowed) {
      const penalty = conditions.refund_before_departure.penalty_amount
        ? ` (${conditions.refund_before_departure.penalty_currency || ""} ${conditions.refund_before_departure.penalty_amount} fee)`.trim()
        : "";
      parts.push(`Refundable before departure${penalty}`);
    } else {
      parts.push("Non-refundable");
    }
  }

  if (conditions.change_before_departure) {
    if (conditions.change_before_departure.allowed) {
      const penalty = conditions.change_before_departure.penalty_amount
        ? ` (${conditions.change_before_departure.penalty_currency || ""} ${conditions.change_before_departure.penalty_amount} fee)`.trim()
        : "";
      parts.push(`Changes allowed${penalty}`);
    } else {
      parts.push("No changes allowed");
    }
  }

  return parts.length > 0 ? parts.join(" • ") : "Not provided";
}

function normalizeOffer(offer: any) {
  const rawSlices = Array.isArray(offer?.slices) ? offer.slices : [];

  const slices = rawSlices.map((slice: any, sliceIdx: number) => {
    const rawSegments = Array.isArray(slice?.segments) ? slice.segments : [];
    const segments = rawSegments.map((seg: any, segIdx: number) => {
      const operatingCarrier = seg?.operating_carrier || null;
      const marketingCarrier = seg?.marketing_carrier || null;

      const marketingCode = marketingCarrier?.iata_code || null;
      const flightNumRaw = seg?.marketing_carrier_flight_number || seg?.operating_carrier_flight_number || "";
      const flightNumber = flightNumRaw
        ? `${marketingCode ? `${marketingCode}` : ""}${flightNumRaw}`
        : "Not provided";

      const passengerBaggages = Array.isArray(seg?.passengers)
        ? seg.passengers[0]?.baggages || []
        : [];

      return {
        id: String(seg?.id || `seg_${sliceIdx}_${segIdx}`),
        operatingCarrierName: operatingCarrier?.name || marketingCarrier?.name || "Not provided",
        operatingCarrierCode: operatingCarrier?.iata_code || null,
        marketingCarrierName: marketingCarrier?.name || operatingCarrier?.name || "Not provided",
        marketingCarrierCode: marketingCode,
        marketingCarrierLogo:
          operatingCarrier?.logo_symbol_url ||
          marketingCarrier?.logo_symbol_url ||
          operatingCarrier?.logo_lockup_url ||
          marketingCarrier?.logo_lockup_url ||
          null,
        flightNumber,
        originCode: seg?.origin?.iata_code || "Not provided",
        originName: seg?.origin?.name || seg?.origin?.city_name || "Not provided",
        destinationCode: seg?.destination?.iata_code || "Not provided",
        destinationName: seg?.destination?.name || seg?.destination?.city_name || "Not provided",
        departureTime: seg?.departing_at || "Not provided",
        arrivalTime: seg?.arriving_at || "Not provided",
        duration: seg?.duration || "Not provided",
        aircraft: seg?.aircraft?.name || "Not provided",
        baggageAllowance: formatBaggageAllowance(passengerBaggages),
      };
    });

    const firstSeg = segments[0];
    const lastSeg = segments[segments.length - 1];

    const direction: "outbound" | "return" | "leg" =
      sliceIdx === 0 ? "outbound" : sliceIdx === 1 && rawSlices.length === 2 ? "return" : "leg";

    return {
      id: String(slice?.id || `slice_${sliceIdx}`),
      direction,
      originCode: slice?.origin?.iata_code || firstSeg?.originCode || "Not provided",
      originName: slice?.origin?.name || firstSeg?.originName || "Not provided",
      destinationCode: slice?.destination?.iata_code || lastSeg?.destinationCode || "Not provided",
      destinationName: slice?.destination?.name || lastSeg?.destinationName || "Not provided",
      departureTime: firstSeg?.departureTime || "Not provided",
      arrivalTime: lastSeg?.arrivalTime || "Not provided",
      duration: slice?.duration || "Not provided",
      stops: Math.max(0, segments.length - 1),
      segments,
    };
  });

  const owner = offer?.owner || null;
  const firstOperating = slices[0]?.segments?.[0]?.operatingCarrierName;
  const totalAmount = Number.parseFloat(String(offer?.total_amount ?? "0"));

  return {
    id: String(offer?.id || ""),
    airlineName: firstOperating || owner?.name || "Not provided",
    airlineLogo:
      owner?.logo_symbol_url ||
      slices[0]?.segments?.[0]?.marketingCarrierLogo ||
      owner?.logo_lockup_url ||
      null,
    totalAmount: Number.isFinite(totalAmount) ? totalAmount : 0,
    currency: String(offer?.total_currency || "USD"),
    expiresAt: offer?.expires_at || null,
    fareConditions: formatFareConditions(offer?.conditions),
    slices,
  };
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse(
      { error: { code: "METHOD_NOT_ALLOWED", message: "Only POST requests are allowed." } },
      405
    );
  }

  try {
    // 1. Authenticate caller via Supabase JWT
    const authHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";

    let userId: string | null = null;
    if (authHeader && supabaseUrl && supabaseAnonKey) {
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      const supabase = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false },
      });
      const { data: { user }, error: userError } = await supabase.auth.getUser(token);
      if (user && !userError) {
        userId = user.id;
      } else if (userError) {
        console.error("[flight-search] JWT verification failed:", userError.message);
      }
    }

    if (!userId) {
      return jsonResponse(
        { error: { code: "UNAUTHORIZED", message: "Authentication required. Please log in to search flights." } },
        401
      );
    }

    // 2. Per-user rate limiting
    const now = Date.now();
    const userLimit = rateLimitMap.get(userId) || { count: 0, resetTime: now + WINDOW_DURATION_MS };
    if (now > userLimit.resetTime) {
      userLimit.count = 0;
      userLimit.resetTime = now + WINDOW_DURATION_MS;
    }
    if (userLimit.count >= MAX_REQUESTS_PER_WINDOW) {
      return jsonResponse(
        { error: { code: "RATE_LIMITED", message: "Too many flight searches. Please wait a few minutes and try again." } },
        429
      );
    }
    userLimit.count += 1;
    rateLimitMap.set(userId, userLimit);

    // 3. Server-side Duffel access token
    const duffelToken = Deno.env.get("DUFFEL_ACCESS_TOKEN");
    if (!duffelToken) {
      return jsonResponse(
        { error: { code: "MISSING_CREDENTIALS", message: "Flight search service is not configured on the server." } },
        500
      );
    }

    // 4. Parse & validate request body
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "Invalid JSON request body." } },
        400
      );
    }

    const origin = String(body.origin || "").trim().toUpperCase();
    const destination = String(body.destination || "").trim().toUpperCase();
    const departureDate = String(body.departureDate || "").trim();
    const returnDate = body.returnDate ? String(body.returnDate).trim() : undefined;
    const cabinClassRaw = String(body.cabinClass || "economy").trim().toLowerCase();
    const rawPassengers = Array.isArray(body.passengers) ? body.passengers : [{ type: "adult" }];
    const maxConnectionsRaw = body.maxConnections;

    if (!IATA_REGEX.test(origin)) {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "Invalid origin airport code. Use a 3-letter IATA code (e.g., BLR)." } },
        400
      );
    }
    if (!IATA_REGEX.test(destination)) {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "Invalid destination airport code. Use a 3-letter IATA code (e.g., JFK)." } },
        400
      );
    }
    if (origin === destination) {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "Origin and destination airports must be different." } },
        400
      );
    }
    if (!isValidIsoDate(departureDate)) {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "Invalid departure date. Use YYYY-MM-DD format." } },
        400
      );
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    if (departureDate < todayIso) {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "Departure date cannot be in the past." } },
        400
      );
    }
    if (returnDate) {
      if (!isValidIsoDate(returnDate)) {
        return jsonResponse(
          { error: { code: "INVALID_INPUT", message: "Invalid return date. Use YYYY-MM-DD format." } },
          400
        );
      }
      if (returnDate < departureDate) {
        return jsonResponse(
          { error: { code: "INVALID_INPUT", message: "Return date must be on or after the departure date." } },
          400
        );
      }
    }
    if (!ALLOWED_CABIN_CLASSES.has(cabinClassRaw)) {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "Invalid cabin class. Allowed: economy, premium_economy, business, first." } },
        400
      );
    }
    if (rawPassengers.length < 1 || rawPassengers.length > 9) {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "Passenger count must be between 1 and 9." } },
        400
      );
    }

    const passengers: Array<{ type?: string; age?: number }> = [];
    for (const p of rawPassengers) {
      const pType = String(p?.type || "adult").trim().toLowerCase();
      if (!ALLOWED_PASSENGER_TYPES.has(pType)) {
        return jsonResponse(
          { error: { code: "INVALID_INPUT", message: "Invalid passenger type. Allowed: adult, child, infant_without_seat." } },
          400
        );
      }
      if (typeof p?.age === "number") {
        if (!Number.isInteger(p.age) || p.age < 0 || p.age > 120) {
          return jsonResponse(
            { error: { code: "INVALID_INPUT", message: "Passenger age must be a valid integer between 0 and 120." } },
            400
          );
        }
        passengers.push({ age: p.age });
      } else if (pType === "child") {
        return jsonResponse(
          { error: { code: "INVALID_INPUT", message: "Age is required for child passengers." } },
          400
        );
      } else {
        passengers.push({ type: pType });
      }
    }

    let maxConnections: number | undefined;
    if (maxConnectionsRaw !== undefined && maxConnectionsRaw !== null && maxConnectionsRaw !== "") {
      const parsed = Number(maxConnectionsRaw);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2) {
        return jsonResponse(
          { error: { code: "INVALID_INPUT", message: "maxConnections must be 0, 1, or 2." } },
          400
        );
      }
      maxConnections = parsed;
    }

    // 5. Build Duffel API v2 Offer Request payload
    const slices: Array<{ origin: string; destination: string; departure_date: string }> = [
      { origin, destination, departure_date: departureDate },
    ];
    if (returnDate) {
      slices.push({ origin: destination, destination: origin, departure_date: returnDate });
    }

    const duffelPayload: Record<string, unknown> = {
      data: {
        slices,
        passengers,
        cabin_class: cabinClassRaw,
        ...(maxConnections !== undefined ? { max_connections: maxConnections } : {}),
      },
    };

    // 6. Call Duffel API v2
    const duffelResponse = await fetch(`${DUFFEL_OFFER_REQUESTS_URL}?return_offers=true`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${duffelToken}`,
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Duffel-Version": "v2",
      },
      body: JSON.stringify(duffelPayload),
    });

    if (!duffelResponse.ok) {
      const errBody = await duffelResponse.json().catch(() => null);
      const firstErr = Array.isArray(errBody?.errors) ? errBody.errors[0] : null;
      const errDetail = firstErr?.message || firstErr?.title || "Duffel API returned an error.";

      console.error("[flight-search] Duffel API error status:", duffelResponse.status, "title:", firstErr?.title || "unknown");

      if (duffelResponse.status === 401 || duffelResponse.status === 403) {
        return jsonResponse(
          { error: { code: "INVALID_TOKEN", message: "Flight provider authentication failed. Please check the server DUFFEL_ACCESS_TOKEN." } },
          502
        );
      }
      if (duffelResponse.status === 429) {
        return jsonResponse(
          { error: { code: "RATE_LIMITED", message: "Flight search rate limit reached. Please try again shortly." } },
          429
        );
      }
      return jsonResponse(
        { error: { code: "DUFFEL_API_ERROR", message: errDetail } },
        502
      );
    }

    const duffelJson = await duffelResponse.json().catch(() => null);
    const rawOffers = duffelJson?.data?.offers;

    if (!Array.isArray(rawOffers)) {
      return jsonResponse(
        { error: { code: "UNEXPECTED_RESPONSE", message: "Received an unexpected response format from the flight provider." } },
        502
      );
    }

    // 7. Normalize offers and sort by lowest total price
    const offers = rawOffers
      .map(normalizeOffer)
      .filter((o: any) => o.id && o.slices.length > 0)
      .sort((a: any, b: any) => a.totalAmount - b.totalAmount);

    return jsonResponse(
      {
        offers,
        searchParams: {
          origin,
          destination,
          departureDate,
          ...(returnDate ? { returnDate } : {}),
          passengerCount: passengers.length,
          cabinClass: cabinClassRaw,
          tripType: returnDate ? "return" : "one_way",
        },
        fetchedAt: new Date().toISOString(),
      },
      200
    );
  } catch (err: any) {
    console.error("[flight-search] Internal error:", err?.message || "unknown");
    return jsonResponse(
      { error: { code: "SERVER_ERROR", message: "An internal error occurred while searching for flights." } },
      500
    );
  }
});
