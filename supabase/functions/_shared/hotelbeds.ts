// Shared server-side Hotelbeds mTLS + SHA-256 authentication helper
// Used by Hotelbeds Supabase Edge Functions (e.g., hotelbeds-destinations).
//
// SECURITY:
// - Reads HOTELBEDS_API_KEY, HOTELBEDS_API_SECRET, HOTELBEDS_CLIENT_CERT_B64,
//   and HOTELBEDS_CLIENT_KEY_B64 exclusively from Deno.env.
// - Never logs or returns API keys, secrets, certificates, private keys, or signatures.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

export const HOTELBEDS_MTLS_TEST_BASE_URL = "https://api-mtls.test.hotelbeds.com";
export const HOTELBEDS_CONTENT_TEST_BASE_URL = "https://api.test.hotelbeds.com";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export async function verifySupabaseUser(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("Authorization");
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";

  if (!authHeader || !supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
  });

  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return null;
  }
  return user.id;
}

function normalizePem(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();
}

function decodeBase64Utf8(b64: string): { ok: true; value: string } | { ok: false; reason: string } {
  const cleaned = b64.trim().replace(/^["']|["']$/g, "").replace(/\s+/g, "");
  if (!cleaned) {
    return { ok: false, reason: "empty_base64" };
  }
  try {
    const normalized = cleaned.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + "=".repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, value: decoded };
  } catch {
    return { ok: false, reason: "invalid_base64" };
  }
}

function hasValidPemBoundaries(pem: string, label: string): boolean {
  const beginMarker = `-----BEGIN ${label}-----`;
  const endMarker = `-----END ${label}-----`;
  return (
    pem.startsWith(beginMarker) &&
    pem.endsWith(endMarker) &&
    pem.length > beginMarker.length + endMarker.length
  );
}

async function computeSha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function sanitizeProviderText(text: string, secrets: string[] = []): string {
  let clean = text.slice(0, 400);
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      clean = clean.split(secret).join("[REDACTED]");
    }
  }
  clean = clean.replace(/-----BEGIN[\s\S]*?-----END[^\n]*-----/g, "[REDACTED_PEM]");
  return clean;
}

export interface HotelbedsError {
  code:
    | "UNSUPPORTED_RUNTIME"
    | "MISSING_SECRETS"
    | "INVALID_PEM"
    | "MTLS_CLIENT_ERROR"
    | "TIMEOUT"
    | "NETWORK_ERROR";
  message: string;
  httpStatus: number;
}

export interface HotelbedsRequestResult {
  ok: true;
  status: number;
  bodyText: string;
  requestUrl: string;
  secretsToRedact: string[];
}

export interface HotelbedsRequestFailure {
  ok: false;
  error: HotelbedsError;
}

/**
 * Executes an authenticated mTLS GET request against the Hotelbeds APItude TEST environment.
 */
export async function hotelbedsMtlsGet(
  pathWithQuery: string,
  timeoutMs: number = 12000
): Promise<HotelbedsRequestResult | HotelbedsRequestFailure> {
  const createHttpClient = (Deno as any).createHttpClient;
  if (typeof createHttpClient !== "function") {
    return {
      ok: false,
      error: {
        code: "UNSUPPORTED_RUNTIME",
        message: "The deployed Edge Runtime does not support Deno.createHttpClient() for mTLS.",
        httpStatus: 500,
      },
    };
  }

  const apiKey = (Deno.env.get("HOTELBEDS_API_KEY") || "").trim();
  const apiSecret = (Deno.env.get("HOTELBEDS_API_SECRET") || "").trim();
  const rawCertB64 = Deno.env.get("HOTELBEDS_CLIENT_CERT_B64") || "";
  const rawKeyB64 = Deno.env.get("HOTELBEDS_CLIENT_KEY_B64") || "";

  if (!apiKey || !apiSecret || !rawCertB64 || !rawKeyB64) {
    return {
      ok: false,
      error: {
        code: "MISSING_SECRETS",
        message: "Hotelbeds server credentials are not fully configured.",
        httpStatus: 500,
      },
    };
  }

  const decodedCert = decodeBase64Utf8(rawCertB64);
  const decodedKey = decodeBase64Utf8(rawKeyB64);

  if (!decodedCert.ok || !decodedKey.ok) {
    return {
      ok: false,
      error: {
        code: "INVALID_PEM",
        message: "Invalid Base64-encoded Hotelbeds client certificate or private key.",
        httpStatus: 500,
      },
    };
  }

  const cert = normalizePem(decodedCert.value);
  const key = normalizePem(decodedKey.value);

  if (
    !hasValidPemBoundaries(cert, "CERTIFICATE") ||
    key.includes("-----BEGIN ENCRYPTED PRIVATE KEY-----") ||
    !hasValidPemBoundaries(key, "PRIVATE KEY")
  ) {
    return {
      ok: false,
      error: {
        code: "INVALID_PEM",
        message: "Hotelbeds certificate or private key does not match expected PEM format.",
        httpStatus: 500,
      },
    };
  }

  let client: any = null;
  try {
    try {
      client = createHttpClient({ cert, key });
    } catch {
      client = createHttpClient({ certChain: cert, privateKey: key });
    }
  } catch {
    return {
      ok: false,
      error: {
        code: "MTLS_CLIENT_ERROR",
        message: "Failed to initialize Hotelbeds mTLS HTTP client.",
        httpStatus: 500,
      },
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await computeSha256Hex(`${apiKey}${apiSecret}${timestamp}`);
    const url = `${HOTELBEDS_MTLS_TEST_BASE_URL}${pathWithQuery}`;

    const upstreamRes = await fetch(url, {
      method: "GET",
      // @ts-ignore: Deno-specific HttpClient option for mTLS
      client,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "Api-key": apiKey,
        "X-Signature": signature,
      },
    });

    const bodyText = await upstreamRes.text();
    return {
      ok: true,
      status: upstreamRes.status,
      bodyText,
      requestUrl: url,
      secretsToRedact: [apiKey, apiSecret, signature],
    };
  } catch (err: any) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      error: {
        code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
        message: isAbort
          ? "Hotelbeds destination lookup timed out. Please try again."
          : "Unable to complete mTLS request to Hotelbeds.",
        httpStatus: isAbort ? 504 : 502,
      },
    };
  } finally {
    clearTimeout(timeoutId);
    if (client && typeof client.close === "function") {
      try {
        client.close();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

/**
 * Executes an authenticated GET request against the standard Hotelbeds Hotel Content API TEST host
 * (https://api.test.hotelbeds.com).
 * mTLS is reserved for Hotel Booking API endpoints on api-mtls.test.hotelbeds.com.
 */
export async function hotelbedsContentGet(
  pathWithQuery: string,
  timeoutMs: number = 15000
): Promise<HotelbedsRequestResult | HotelbedsRequestFailure> {
  const apiKey = (Deno.env.get("HOTELBEDS_API_KEY") || "").trim();
  const apiSecret = (Deno.env.get("HOTELBEDS_API_SECRET") || "").trim();

  if (!apiKey || !apiSecret) {
    return {
      ok: false,
      error: {
        code: "MISSING_SECRETS",
        message: "Hotelbeds API key or secret is not configured on the server.",
        httpStatus: 500,
      },
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const url = `${HOTELBEDS_CONTENT_TEST_BASE_URL}${pathWithQuery}`;

  try {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await computeSha256Hex(`${apiKey}${apiSecret}${timestamp}`);

    const upstreamRes = await fetch(url, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "Api-key": apiKey,
        "X-Signature": signature,
      },
    });

    const bodyText = await upstreamRes.text();
    return {
      ok: true,
      status: upstreamRes.status,
      bodyText,
      requestUrl: url,
      secretsToRedact: [apiKey, apiSecret, signature],
    };
  } catch (err: any) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      error: {
        code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
        message: isAbort
          ? "Hotelbeds Content API request timed out. Please try again."
          : "Unable to reach the Hotelbeds Content API test endpoint.",
        httpStatus: isAbort ? 504 : 502,
      },
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Executes an authenticated mTLS POST request against the Hotelbeds Hotel Booking API TEST host
 * (https://api-mtls.test.hotelbeds.com).
 * Used for /hotel-api/1.0/hotels (Availability) and /hotel-api/1.0/checkrates (CheckRate).
 */
export async function hotelbedsMtlsPost(
  path: string,
  payload: unknown,
  timeoutMs: number = 20000
): Promise<HotelbedsRequestResult | HotelbedsRequestFailure> {
  const createHttpClient = (Deno as any).createHttpClient;
  if (typeof createHttpClient !== "function") {
    return {
      ok: false,
      error: {
        code: "UNSUPPORTED_RUNTIME",
        message: "The deployed Edge Runtime does not support Deno.createHttpClient() for mTLS.",
        httpStatus: 500,
      },
    };
  }

  const apiKey = (Deno.env.get("HOTELBEDS_API_KEY") || "").trim();
  const apiSecret = (Deno.env.get("HOTELBEDS_API_SECRET") || "").trim();
  const rawCertB64 = Deno.env.get("HOTELBEDS_CLIENT_CERT_B64") || "";
  const rawKeyB64 = Deno.env.get("HOTELBEDS_CLIENT_KEY_B64") || "";

  if (!apiKey || !apiSecret || !rawCertB64 || !rawKeyB64) {
    return {
      ok: false,
      error: {
        code: "MISSING_SECRETS",
        message: "Hotelbeds server credentials are not fully configured.",
        httpStatus: 500,
      },
    };
  }

  const decodedCert = decodeBase64Utf8(rawCertB64);
  const decodedKey = decodeBase64Utf8(rawKeyB64);

  if (!decodedCert.ok || !decodedKey.ok) {
    return {
      ok: false,
      error: {
        code: "INVALID_PEM",
        message: "Invalid Base64-encoded Hotelbeds client certificate or private key.",
        httpStatus: 500,
      },
    };
  }

  const cert = normalizePem(decodedCert.value);
  const key = normalizePem(decodedKey.value);

  if (
    !hasValidPemBoundaries(cert, "CERTIFICATE") ||
    key.includes("-----BEGIN ENCRYPTED PRIVATE KEY-----") ||
    !hasValidPemBoundaries(key, "PRIVATE KEY")
  ) {
    return {
      ok: false,
      error: {
        code: "INVALID_PEM",
        message: "Hotelbeds certificate or private key does not match expected PEM format.",
        httpStatus: 500,
      },
    };
  }

  let client: any = null;
  try {
    try {
      client = createHttpClient({ cert, key });
    } catch {
      client = createHttpClient({ certChain: cert, privateKey: key });
    }
  } catch {
    return {
      ok: false,
      error: {
        code: "MTLS_CLIENT_ERROR",
        message: "Failed to initialize Hotelbeds mTLS HTTP client.",
        httpStatus: 500,
      },
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const url = `${HOTELBEDS_MTLS_TEST_BASE_URL}${path}`;

  try {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await computeSha256Hex(`${apiKey}${apiSecret}${timestamp}`);

    const upstreamRes = await fetch(url, {
      method: "POST",
      // @ts-ignore: Deno-specific HttpClient option for mTLS
      client,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Api-key": apiKey,
        "X-Signature": signature,
      },
      body: JSON.stringify(payload),
    });

    const bodyText = await upstreamRes.text();
    return {
      ok: true,
      status: upstreamRes.status,
      bodyText,
      requestUrl: url,
      secretsToRedact: [apiKey, apiSecret, signature],
    };
  } catch (err: any) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      error: {
        code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
        message: isAbort
          ? "Hotelbeds Booking API request timed out. Please try again."
          : "Unable to complete mTLS request to Hotelbeds Booking API.",
        httpStatus: isAbort ? 504 : 502,
      },
    };
  } finally {
    clearTimeout(timeoutId);
    if (client && typeof client.close === "function") {
      try {
        client.close();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
