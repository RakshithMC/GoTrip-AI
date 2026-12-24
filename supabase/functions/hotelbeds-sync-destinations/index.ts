// Supabase Edge Function: hotelbeds-sync-destinations
// Controlled server-side synchronization job for Hotelbeds HOTEL Content API destinations.
// Stores official destination codes into public.hotelbeds_destinations and tracks sync state
// in public.hotelbeds_sync_state.
//
// SECURITY:
// - Requires valid Supabase JWT authentication (verify_jwt = true + explicit getUser check).
// - Uses SUPABASE_SERVICE_ROLE_KEY strictly server-side for DB writes (clients are read-only).
// - Reuses _shared/hotelbeds.ts for mTLS and SHA-256 X-Signature authentication.
// - Never exposes API keys, secrets, certificates, private keys, or signatures.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  corsHeaders,
  hotelbedsContentGet,
  jsonResponse,
  sanitizeProviderText,
  verifySupabaseUser,
} from "../_shared/hotelbeds.ts";

const COUNTRY_CODE_REGEX = /^[A-Z]{2}$/;
const LANGUAGE_CODE_REGEX = /^[A-Z]{3}$/;
const DEFAULT_PAGE_SIZE = 500;
const MAX_PAGE_SIZE = 1000;
const MAX_PAGES_PER_RUN = 10;

interface DestinationRow {
  code: string;
  name: string;
  country_code: string;
  language: string;
  last_synced_at: string;
}

function normalizeRow(raw: any, language: string, syncedAt: string): DestinationRow | null {
  if (!raw || typeof raw !== "object") return null;
  const code = String(raw.code || "").trim().toUpperCase();
  if (!code) return null;

  let name = "";
  if (typeof raw.name === "string") {
    name = raw.name.trim();
  } else if (raw.name && typeof raw.name === "object" && typeof raw.name.content === "string") {
    name = raw.name.content.trim();
  }

  const countryCode = String(raw.countryCode || "").trim().toUpperCase();
  if (!countryCode) return null;

  return {
    code,
    name: name || code,
    country_code: countryCode,
    language,
    last_synced_at: syncedAt,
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

  // 1. Require authenticated caller
  const userId = await verifySupabaseUser(req);
  if (!userId) {
    return jsonResponse(
      { error: { code: "UNAUTHORIZED", message: "Authentication required to trigger destination sync." } },
      401
    );
  }

  // 2. Initialize server-side Supabase admin client (writes bypass RLS; clients remain SELECT-only)
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { error: { code: "SERVER_CONFIG_ERROR", message: "Server database credentials are missing." } },
      500
    );
  }
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  // 3. Parse & validate sync options
  const body = await req.json().catch(() => ({}));
  const countryCode = String(body?.countryCode || "").trim().toUpperCase();
  const languageRaw = String(body?.language || "ENG").trim().toUpperCase();
  const language = LANGUAGE_CODE_REGEX.test(languageRaw) ? languageRaw : "ENG";
  const pageSize = Math.min(Math.max(Number(body?.pageSize) || DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const startFrom = Math.max(Number(body?.startFrom) || 1, 1);
  const maxPages = Math.min(Math.max(Number(body?.maxPages) || MAX_PAGES_PER_RUN, 1), MAX_PAGES_PER_RUN);
  const useIncremental = body?.incremental !== false;

  if (countryCode && !COUNTRY_CODE_REGEX.test(countryCode)) {
    return jsonResponse(
      { error: { code: "INVALID_INPUT", message: "Invalid countryCode. Use a 2-letter ISO 3166-1 code (e.g., IN, AE)." } },
      400
    );
  }

  const syncKey = countryCode ? `destinations:${countryCode}:${language}` : `destinations:ALL:${language}`;
  const runStartedAt = new Date().toISOString();
  const todayDate = runStartedAt.slice(0, 10);

  // 4. Read prior sync state (for incremental lastUpdateTime if available)
  const { data: priorState } = await supabaseAdmin
    .from("hotelbeds_sync_state")
    .select("last_update_date, last_successful_sync_at")
    .eq("sync_key", syncKey)
    .maybeSingle();

  const lastUpdateDate =
    useIncremental && priorState?.last_update_date ? String(priorState.last_update_date) : null;

  await supabaseAdmin.from("hotelbeds_sync_state").upsert(
    {
      sync_key: syncKey,
      status: "running",
      last_error: null,
      updated_at: runStartedAt,
    },
    { onConflict: "sync_key" }
  );

  let currentFrom = startFrom;
  let pagesProcessed = 0;
  let totalSynced = 0;
  let totalReported = 0;
  let hasMore = false;
  let incrementalApplied = Boolean(lastUpdateDate);
  let lastRequestUrl: string | null = null;
  let lastHttpStatus: number | null = null;

  try {
    while (pagesProcessed < maxPages) {
      const currentTo = currentFrom + pageSize - 1;
      const params = new URLSearchParams({
        fields: "code,name,countryCode",
        language,
        from: String(currentFrom),
        to: String(currentTo),
      });

      if (countryCode) {
        params.set("countryCodes", countryCode);
      }
      if (incrementalApplied && lastUpdateDate) {
        params.set("lastUpdateTime", lastUpdateDate);
      }

      const pathWithQuery = `/hotel-content-api/1.0/locations/destinations?${params.toString()}`;
      let apiResult = await hotelbedsContentGet(pathWithQuery, 15000);

      // If incremental parameter was rejected with 400 by the destinations endpoint, retry once without it
      if (
        apiResult.ok &&
        apiResult.status === 400 &&
        incrementalApplied &&
        lastUpdateDate
      ) {
        incrementalApplied = false;
        params.delete("lastUpdateTime");
        apiResult = await hotelbedsContentGet(
          `/hotel-content-api/1.0/locations/destinations?${params.toString()}`,
          15000
        );
      }

      if (!apiResult.ok) {
        throw new Error(apiResult.error.message);
      }

      lastRequestUrl = apiResult.requestUrl;
      lastHttpStatus = apiResult.status;

      if (apiResult.status === 401 || apiResult.status === 403) {
        const sanitized = sanitizeProviderText(apiResult.bodyText, apiResult.secretsToRedact);
        throw new Error(`Hotelbeds Content API authentication failed (HTTP ${apiResult.status}) at ${apiResult.requestUrl}: ${sanitized}`);
      }

      if (apiResult.status === 429) {
        throw new Error(`Hotelbeds rate limit reached (HTTP 429) at ${apiResult.requestUrl}. Retry later.`);
      }

      if (apiResult.status < 200 || apiResult.status >= 300) {
        const sanitized = sanitizeProviderText(apiResult.bodyText, apiResult.secretsToRedact);
        throw new Error(`Hotelbeds returned HTTP ${apiResult.status} at ${apiResult.requestUrl}: ${sanitized}`);
      }

      const parsed = JSON.parse(apiResult.bodyText);
      const rawList = Array.isArray(parsed?.destinations)
        ? parsed.destinations
        : Array.isArray(parsed)
        ? parsed
        : [];

      if (typeof parsed?.total === "number") {
        totalReported = parsed.total;
      } else if (pagesProcessed === 0) {
        totalReported = rawList.length;
      }

      // Deduplicate within page by official destination code
      const dedupedMap = new Map<string, DestinationRow>();
      for (const rawItem of rawList) {
        const row = normalizeRow(rawItem, language, runStartedAt);
        if (row) {
          dedupedMap.set(row.code, row);
        }
      }

      const batch = Array.from(dedupedMap.values());
      if (batch.length > 0) {
        const { error: upsertError } = await supabaseAdmin
          .from("hotelbeds_destinations")
          .upsert(batch, { onConflict: "code" });

        if (upsertError) {
          throw new Error(`Database upsert failed: ${upsertError.message}`);
        }
        totalSynced += batch.length;
      }

      pagesProcessed += 1;

      if (rawList.length < pageSize || (totalReported > 0 && currentTo >= totalReported)) {
        hasMore = false;
        break;
      }

      currentFrom = currentTo + 1;
      hasMore = true;
    }

    const finishedAt = new Date().toISOString();
    await supabaseAdmin.from("hotelbeds_sync_state").upsert(
      {
        sync_key: syncKey,
        status: "succeeded",
        last_successful_sync_at: finishedAt,
        last_update_date: todayDate,
        records_synced: totalSynced,
        total_reported: totalReported,
        last_error: null,
        updated_at: finishedAt,
      },
      { onConflict: "sync_key" }
    );

    return jsonResponse(
      {
        syncKey,
        status: "succeeded",
        recordsSynced: totalSynced,
        totalReported,
        pagesProcessed,
        incrementalApplied,
        hasMore,
        nextFrom: hasMore ? currentFrom : null,
        lastSuccessfulSyncAt: finishedAt,
      },
      200
    );
  } catch (err: any) {
    const safeError = String(err?.message || "Destination sync failed.").slice(0, 300);
    await supabaseAdmin.from("hotelbeds_sync_state").upsert(
      {
        sync_key: syncKey,
        status: "failed",
        last_error: safeError,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "sync_key" }
    );

    return jsonResponse(
      {
        error: {
          code: "SYNC_FAILED",
          message: safeError,
          httpStatus: lastHttpStatus,
          requestUrl: lastRequestUrl,
        },
        syncKey,
        recordsSynced: totalSynced,
        totalReported,
        pagesProcessed,
      },
      502
    );
  }
});
