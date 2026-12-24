// Supabase Edge Function: hotelbeds-hotel-search
// Phase 2.2: Hotelbeds Hotel Availability Search & Rate Verification (CheckRate)
//
// Endpoints used:
// - Availability: POST https://api-mtls.test.hotelbeds.com/hotel-api/1.0/hotels (mTLS)
// - CheckRate:    POST https://api-mtls.test.hotelbeds.com/hotel-api/1.0/checkrates (mTLS)
// - Enrichment:   GET  https://api.test.hotelbeds.com/hotel-content-api/1.0/hotels (standard Content API)
//
// SECURITY:
// - Strictly requires Supabase JWT authentication (verify_jwt = true + explicit getUser check).
// - All Hotelbeds credentials, Base64 certs, private keys, and SHA-256 signatures remain server-side.
// - Never returns mock hotels or invented availability/amenities/policies.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  corsHeaders,
  hotelbedsContentGet,
  hotelbedsMtlsPost,
  jsonResponse,
  sanitizeProviderText,
  verifySupabaseUser,
} from "../_shared/hotelbeds.ts";

const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
const MAX_REQUESTS_PER_WINDOW = 20;
const WINDOW_DURATION_MS = 10 * 60 * 1000;

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DEST_CODE_REGEX = /^[A-Z0-9]{1,10}$/;
const HOTELBEDS_IMAGE_BASE = "https://photos.hotelbeds.com/giata/bigger/";
const MAX_ENRICHED_HOTELS = 15;

function isValidIsoDate(dateStr: string): boolean {
  if (!DATE_REGEX.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

function parseStarRating(categoryCode?: string, categoryName?: string): number | null {
  const source = `${categoryCode || ""} ${categoryName || ""}`;
  const match = source.match(/([1-5])/);
  return match ? Number(match[1]) : null;
}

function normalizeCancellationPolicies(rawPolicies: any): Array<{ amount: number; from: string }> {
  if (!Array.isArray(rawPolicies)) return [];
  return rawPolicies
    .map((p: any) => ({
      amount: Number.parseFloat(String(p?.amount ?? "0")),
      from: String(p?.from || ""),
    }))
    .filter((p) => Number.isFinite(p.amount) && p.from.length > 0);
}

function normalizeRate(rawRate: any, fallbackCurrency: string) {
  const net = Number.parseFloat(String(rawRate?.net ?? "0"));
  const selling = rawRate?.sellingRate !== undefined
    ? Number.parseFloat(String(rawRate.sellingRate))
    : null;

  return {
    rateKey: String(rawRate?.rateKey || ""),
    rateClass: String(rawRate?.rateClass || "NOR"),
    rateType: String(rawRate?.rateType || "RECHECK"),
    net: Number.isFinite(net) ? net : 0,
    sellingRate: selling !== null && Number.isFinite(selling) ? selling : null,
    currency: String(rawRate?.currency || fallbackCurrency || "EUR"),
    boardCode: String(rawRate?.boardCode || ""),
    boardName: String(rawRate?.boardName || "Not provided"),
    allotment: typeof rawRate?.allotment === "number" ? rawRate.allotment : null,
    paymentType: String(rawRate?.paymentType || "Not provided"),
    cancellationPolicies: normalizeCancellationPolicies(rawRate?.cancellationPolicies),
    rooms: typeof rawRate?.rooms === "number" ? rawRate.rooms : 1,
    adults: typeof rawRate?.adults === "number" ? rawRate.adults : 1,
    children: typeof rawRate?.children === "number" ? rawRate.children : 0,
  };
}

interface ContentEnrichment {
  images: string[];
  address: string | null;
  city: string | null;
  amenities: string[];
}

async function fetchContentEnrichment(hotelCodes: number[]): Promise<Map<number, ContentEnrichment>> {
  const map = new Map<number, ContentEnrichment>();
  if (hotelCodes.length === 0) return map;

  const codesParam = hotelCodes.slice(0, MAX_ENRICHED_HOTELS).join(",");
  const path = `/hotel-content-api/1.0/hotels?codes=${encodeURIComponent(codesParam)}&fields=code,address,city,images,facilities&language=ENG&from=1&to=${Math.min(hotelCodes.length, MAX_ENRICHED_HOTELS)}`;

  const res = await hotelbedsContentGet(path, 10000);
  if (!res.ok || res.status < 200 || res.status >= 300) {
    return map; // Graceful degradation: return availability without invented details
  }

  try {
    const parsed = JSON.parse(res.bodyText);
    const list = Array.isArray(parsed?.hotels) ? parsed.hotels : [];
    for (const h of list) {
      const code = Number(h?.code);
      if (!Number.isFinite(code)) continue;

      const images: string[] = Array.isArray(h?.images)
        ? h.images
            .map((img: any) => (typeof img?.path === "string" ? `${HOTELBEDS_IMAGE_BASE}${img.path}` : null))
            .filter((u: string | null): u is string => Boolean(u))
            .slice(0, 6)
        : [];

      const address =
        typeof h?.address?.content === "string"
          ? h.address.content.trim()
          : typeof h?.address === "string"
          ? h.address.trim()
          : null;

      const city =
        typeof h?.city?.content === "string"
          ? h.city.content.trim()
          : typeof h?.city === "string"
          ? h.city.trim()
          : null;

      const amenities: string[] = Array.isArray(h?.facilities)
        ? h.facilities
            .map((f: any) =>
              typeof f?.description?.content === "string"
                ? f.description.content.trim()
                : null
            )
            .filter((a: string | null): a is string => Boolean(a))
            .slice(0, 8)
        : [];

      map.set(code, { images, address: address || null, city: city || null, amenities });
    }
  } catch {
    // Ignore enrichment parse errors; core availability still returns accurately
  }

  return map;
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

  // 1. Authenticate caller via Supabase JWT
  const userId = await verifySupabaseUser(req);
  if (!userId) {
    return jsonResponse(
      { error: { code: "UNAUTHORIZED", message: "Authentication required. Please log in to search hotels." } },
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
      { error: { code: "RATE_LIMITED", message: "Too many hotel searches. Please wait a few minutes and try again." } },
      429
    );
  }
  userLimit.count += 1;
  rateLimitMap.set(userId, userLimit);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return jsonResponse(
      { error: { code: "INVALID_INPUT", message: "Invalid JSON request body." } },
      400
    );
  }

  const action = String(body.action || "search").trim();

  // ── ACTION: CheckRate (verify live rate & cancellation policies) ───────────
  if (action === "checkRate") {
    const rateKey = String(body.rateKey || "").trim();
    if (!rateKey) {
      return jsonResponse(
        { error: { code: "INVALID_INPUT", message: "rateKey is required for rate verification." } },
        400
      );
    }

    const checkRes = await hotelbedsMtlsPost(
      "/hotel-api/1.0/checkrates",
      { rooms: [{ rateKey }] },
      20000
    );

    if (!checkRes.ok) {
      return jsonResponse(
        { error: { code: checkRes.error.code, message: checkRes.error.message } },
        checkRes.error.httpStatus
      );
    }

    if (checkRes.status === 401 || checkRes.status === 403) {
      return jsonResponse(
        { error: { code: "AUTH_ERROR", message: "Hotelbeds authentication failed during rate verification." } },
        502
      );
    }

    if (checkRes.status === 429) {
      return jsonResponse(
        { error: { code: "RATE_LIMITED", message: "Hotelbeds rate limit reached. Please retry shortly." } },
        429
      );
    }

    if (checkRes.status < 200 || checkRes.status >= 300) {
      const sanitized = sanitizeProviderText(checkRes.bodyText, checkRes.secretsToRedact);
      return jsonResponse(
        {
          error: {
            code: "CHECKRATE_FAILED",
            message: `Hotelbeds CheckRate returned HTTP ${checkRes.status}: ${sanitized}`,
            httpStatus: checkRes.status,
            requestUrl: checkRes.requestUrl,
          },
        },
        502
      );
    }

    const parsed = JSON.parse(checkRes.bodyText);
    const hotel = parsed?.hotel || null;
    const rawRate = hotel?.rooms?.[0]?.rates?.[0] || null;
    if (!hotel || !rawRate) {
      return jsonResponse(
        { error: { code: "RATE_UNAVAILABLE", message: "This rate is no longer available." } },
        404
      );
    }

    const normalized = normalizeRate(rawRate, String(hotel.currency || "EUR"));
    return jsonResponse(
      {
        verified: true,
        hotelCode: Number(hotel.code),
        hotelName: String(hotel.name || ""),
        currency: String(hotel.currency || normalized.currency),
        rate: normalized,
        checkedAt: new Date().toISOString(),
      },
      200
    );
  }

  // ── ACTION: Availability Search ────────────────────────────────────────────
  if (action !== "search") {
    return jsonResponse(
      { error: { code: "INVALID_INPUT", message: "Unsupported action. Use 'search' or 'checkRate'." } },
      400
    );
  }

  let destinationCode = String(body.destinationCode || "").trim().toUpperCase();
  const destinationName = String(body.destinationName || "").trim();
  const checkIn = String(body.checkIn || "").trim();
  const checkOut = String(body.checkOut || "").trim();
  const rooms = Number(body.rooms ?? 1);
  const adults = Number(body.adults ?? 1);
  const children = Number(body.children ?? 0);
  const childrenAges: number[] = Array.isArray(body.childrenAges)
    ? body.childrenAges.map((a: unknown) => Number(a))
    : [];

  // If caller didn't pass destinationCode, look it up in public.hotelbeds_destinations (respecting RLS)
  if (!destinationCode && destinationName) {
    const authHeader = req.headers.get("Authorization") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    if (supabaseUrl && supabaseAnonKey) {
      const supabase = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false },
        global: { headers: { Authorization: authHeader } },
      });
      const escaped = destinationName.split(",")[0].trim().replace(/[%_,]/g, "");
      if (escaped) {
        const { data: matched } = await supabase
          .from("hotelbeds_destinations")
          .select("code")
          .ilike("name", `%${escaped}%`)
          .limit(1)
          .maybeSingle();
        if (matched?.code) {
          destinationCode = String(matched.code).toUpperCase();
        }
      }
    }
  }

  if (!destinationCode || !DEST_CODE_REGEX.test(destinationCode)) {
    return jsonResponse(
      {
        error: {
          code: "INVALID_DESTINATION",
          message: destinationName
            ? `Hotel availability is currently unavailable for "${destinationName}". We could not find a supported Hotelbeds destination.`
            : "Hotel availability is currently unavailable for this destination. Please choose a supported city.",
        },
      },
      400
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  if (!isValidIsoDate(checkIn) || checkIn < todayIso) {
    return jsonResponse(
      { error: { code: "INVALID_DATES", message: "Check-in date must be a valid YYYY-MM-DD date today or later." } },
      400
    );
  }
  if (!isValidIsoDate(checkOut) || checkOut <= checkIn) {
    return jsonResponse(
      { error: { code: "INVALID_DATES", message: "Check-out date must be strictly after the check-in date." } },
      400
    );
  }
  if (!Number.isInteger(rooms) || rooms < 1 || rooms > 8) {
    return jsonResponse(
      { error: { code: "INVALID_OCCUPANCY", message: "Rooms must be an integer between 1 and 8." } },
      400
    );
  }
  if (!Number.isInteger(adults) || adults < 1 || adults > 16) {
    return jsonResponse(
      { error: { code: "INVALID_OCCUPANCY", message: "Adults must be an integer between 1 and 16." } },
      400
    );
  }
  if (!Number.isInteger(children) || children < 0 || children > 8) {
    return jsonResponse(
      { error: { code: "INVALID_OCCUPANCY", message: "Children must be an integer between 0 and 8." } },
      400
    );
  }

  const paxes: Array<{ type: "CH"; age: number }> = [];
  if (children > 0) {
    if (childrenAges.length !== children || childrenAges.some((a) => !Number.isInteger(a) || a < 0 || a > 17)) {
      return jsonResponse(
        { error: { code: "INVALID_OCCUPANCY", message: "Valid age (0-17) is required for each child guest." } },
        400
      );
    }
    for (const age of childrenAges) {
      paxes.push({ type: "CH", age });
    }
  }

  const availabilityPayload = {
    stay: {
      checkIn,
      checkOut,
    },
    occupancies: [
      {
        rooms,
        adults,
        children,
        ...(paxes.length > 0 ? { paxes } : {}),
      },
    ],
    destination: {
      code: destinationCode,
    },
  };

  // Call Hotelbeds Booking API over verified mTLS
  const apiRes = await hotelbedsMtlsPost("/hotel-api/1.0/hotels", availabilityPayload, 20000);

  if (!apiRes.ok) {
    return jsonResponse(
      { error: { code: apiRes.error.code, message: apiRes.error.message } },
      apiRes.error.httpStatus
    );
  }

  if (apiRes.status === 401 || apiRes.status === 403) {
    const sanitized = sanitizeProviderText(apiRes.bodyText, apiRes.secretsToRedact);
    return jsonResponse(
      {
        error: {
          code: "AUTH_ERROR",
          message: `Hotelbeds Booking API authentication failed (HTTP ${apiRes.status}): ${sanitized}`,
          httpStatus: apiRes.status,
          requestUrl: apiRes.requestUrl,
        },
      },
      502
    );
  }

  if (apiRes.status === 429) {
    return jsonResponse(
      { error: { code: "RATE_LIMITED", message: "Hotelbeds rate limit reached. Please retry shortly." } },
      429
    );
  }

  if (apiRes.status < 200 || apiRes.status >= 300) {
    const sanitized = sanitizeProviderText(apiRes.bodyText, apiRes.secretsToRedact);
    return jsonResponse(
      {
        error: {
          code: "PROVIDER_ERROR",
          message: `Hotelbeds returned HTTP ${apiRes.status}: ${sanitized}`,
          httpStatus: apiRes.status,
          requestUrl: apiRes.requestUrl,
        },
      },
      502
    );
  }

  let parsed: any = null;
  try {
    parsed = JSON.parse(apiRes.bodyText);
  } catch {
    return jsonResponse(
      { error: { code: "INVALID_RESPONSE", message: "Received invalid JSON from Hotelbeds Booking API." } },
      502
    );
  }

  const rawHotels: any[] = Array.isArray(parsed?.hotels?.hotels) ? parsed.hotels.hotels : [];
  if (rawHotels.length === 0) {
    return jsonResponse(
      {
        hotels: [],
        destinationCode,
        checkIn,
        checkOut,
        total: 0,
        fetchedAt: new Date().toISOString(),
      },
      200
    );
  }

  // Enrich top returned hotels with official photos, address & amenities from Content API (non-blocking fallback)
  const limitedHotels = rawHotels.slice(0, MAX_ENRICHED_HOTELS);
  const hotelCodes = limitedHotels
    .map((h: any) => Number(h?.code))
    .filter((c: number) => Number.isFinite(c));
  const enrichmentMap = await fetchContentEnrichment(hotelCodes);

  const hotels = limitedHotels
    .map((h: any) => {
      const code = Number(h?.code);
      const currency = String(h?.currency || "EUR");
      const minRateNum = Number.parseFloat(String(h?.minRate ?? "0"));
      const enrichment = enrichmentMap.get(code);

      const roomsList = Array.isArray(h?.rooms)
        ? h.rooms.map((r: any) => ({
            code: String(r?.code || ""),
            name: String(r?.name || "Room"),
            rates: Array.isArray(r?.rates)
              ? r.rates
                  .map((rt: any) => normalizeRate(rt, currency))
                  .filter((rt: any) => rt.rateKey.length > 0)
              : [],
          }))
        : [];

      return {
        code,
        name: String(h?.name || "Unnamed Hotel"),
        starRating: parseStarRating(h?.categoryCode, h?.categoryName),
        categoryName: String(h?.categoryName || "Not provided"),
        destinationCode: String(h?.destinationCode || destinationCode),
        destinationName: String(h?.destinationName || destinationName || destinationCode),
        zoneName: h?.zoneName ? String(h.zoneName) : null,
        address: enrichment?.address || null,
        city: enrichment?.city || null,
        latitude: h?.latitude ? Number(h.latitude) : null,
        longitude: h?.longitude ? Number(h.longitude) : null,
        images: enrichment?.images || [],
        amenities: enrichment?.amenities || [],
        minRate: Number.isFinite(minRateNum) ? minRateNum : 0,
        currency,
        rooms: roomsList,
      };
    })
    .sort((a: any, b: any) => a.minRate - b.minRate);

  return jsonResponse(
    {
      hotels,
      destinationCode,
      checkIn,
      checkOut,
      total: rawHotels.length,
      fetchedAt: new Date().toISOString(),
    },
    200
  );
});
