// Supabase Edge Function: hotelbeds-destinations
// Serves official Hotelbeds destination codes from the locally synchronized Supabase table
// (public.hotelbeds_destinations) instead of calling Hotelbeds Content API on every search.
// To refresh destinations from Hotelbeds, use the controlled `hotelbeds-sync-destinations` function.
//
// SECURITY:
// - Strictly requires valid Supabase JWT authentication (verify_jwt = true + explicit getUser check).
// - Preserves RLS by querying with the caller's Authorization JWT.
// - Never exposes Hotelbeds credentials, certificates, private keys, or signatures.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { corsHeaders, jsonResponse, verifySupabaseUser } from "../_shared/hotelbeds.ts";

const COUNTRY_CODE_REGEX = /^[A-Z]{2}$/;
const MAX_PAGE_SIZE = 1000;

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST" && req.method !== "GET") {
    return jsonResponse(
      { error: { code: "METHOD_NOT_ALLOWED", message: "Only GET or POST requests are allowed." } },
      405
    );
  }

  // 1. Authenticate caller via Supabase JWT
  const userId = await verifySupabaseUser(req);
  if (!userId) {
    return jsonResponse(
      { error: { code: "UNAUTHORIZED", message: "Authentication required. Please log in." } },
      401
    );
  }

  const authHeader = req.headers.get("Authorization") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";

  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse(
      { error: { code: "SERVER_CONFIG_ERROR", message: "Supabase environment is not configured." } },
      500
    );
  }

  // Create RLS-scoped client using caller's JWT
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authHeader } },
  });

  // 2. Parse & validate parameters
  let countryCode = "";
  let query = "";
  let from = 1;
  let to = 500;

  try {
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      if (body && typeof body === "object") {
        countryCode = String(body.countryCode || "").trim().toUpperCase();
        query = String(body.query || "").trim();
        if (body.from !== undefined) from = Number(body.from);
        if (body.to !== undefined) to = Number(body.to);
      }
    } else {
      const url = new URL(req.url);
      countryCode = (url.searchParams.get("countryCode") || "").trim().toUpperCase();
      query = (url.searchParams.get("query") || "").trim();
      if (url.searchParams.get("from")) from = Number(url.searchParams.get("from"));
      if (url.searchParams.get("to")) to = Number(url.searchParams.get("to"));
    }
  } catch {
    return jsonResponse(
      { error: { code: "INVALID_INPUT", message: "Invalid request parameters." } },
      400
    );
  }

  if (countryCode && !COUNTRY_CODE_REGEX.test(countryCode)) {
    return jsonResponse(
      { error: { code: "INVALID_INPUT", message: "Invalid countryCode. Use a 2-letter ISO 3166-1 code." } },
      400
    );
  }

  if (!Number.isInteger(from) || from < 1 || !Number.isInteger(to) || to < from || to - from + 1 > MAX_PAGE_SIZE) {
    return jsonResponse(
      { error: { code: "INVALID_INPUT", message: `Invalid pagination range. Max page size is ${MAX_PAGE_SIZE}.` } },
      400
    );
  }

  // 3. Query locally synchronized Supabase table (respects RLS)
  let dbQuery = supabase
    .from("hotelbeds_destinations")
    .select("code, name, country_code", { count: "exact" })
    .order("name", { ascending: true })
    .range(from - 1, to - 1);

  if (countryCode) {
    dbQuery = dbQuery.eq("country_code", countryCode);
  }

  if (query) {
    const escaped = query.replace(/[%_,]/g, "");
    if (escaped) {
      dbQuery = dbQuery.or(`name.ilike.%${escaped}%,code.ilike.%${escaped}%`);
    }
  }

  const { data, count, error } = await dbQuery;

  if (error) {
    return jsonResponse(
      { error: { code: "DATABASE_ERROR", message: "Unable to query synchronized destinations." } },
      500
    );
  }

  const destinations = (data || []).map((row: any) => ({
    code: String(row.code),
    name: String(row.name),
    countryCode: String(row.country_code),
  }));

  return jsonResponse(
    {
      destinations,
      total: typeof count === "number" ? count : destinations.length,
      from,
      to,
      source: "supabase",
    },
    200
  );
});
