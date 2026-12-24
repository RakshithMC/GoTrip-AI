// Supabase Edge Function: hotelbeds-mtls-test
// Temporary diagnostic endpoint to verify whether the deployed Supabase Edge Runtime
// supports mTLS client-certificate authentication with the Hotelbeds APItude test endpoint.
//
// SECURITY:
// - Requires valid Supabase JWT authentication (verify_jwt = true + explicit getUser check).
// - Reads HOTELBEDS_API_KEY, HOTELBEDS_API_SECRET, HOTELBEDS_CLIENT_CERT, and HOTELBEDS_CLIENT_KEY
//   exclusively from server-side environment secrets.
// - Never logs or returns certificates, private keys, API keys, API secrets, or SHA-256 signatures.
// - Does NOT implement hotel search, availability, details, booking, or payment.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const HOTELBEDS_MTLS_TEST_URL = "https://api-mtls.test.hotelbeds.com/hotel-api/1.0/status";

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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
  return pem.startsWith(beginMarker) && pem.endsWith(endMarker) && pem.length > beginMarker.length + endMarker.length;
}

async function computeSha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function sanitizeText(text: string, secrets: string[]): string {
  let clean = text.slice(0, 500);
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      clean = clean.split(secret).join("[REDACTED]");
    }
  }
  // Redact any accidental PEM blocks or long hex strings
  clean = clean.replace(/-----BEGIN[\s\S]*?-----END[^\n]*-----/g, "[REDACTED_PEM]");
  return clean;
}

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

  // 1. Enforce Supabase JWT authentication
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
      console.error("[hotelbeds-mtls-test] JWT verification failed:", userError.message);
    }
  }

  if (!userId) {
    return jsonResponse(
      { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
      401
    );
  }

  // 2. Check runtime support for Deno.createHttpClient()
  const createHttpClient = (Deno as any).createHttpClient;
  const runtimeSupportsCreateHttpClient = typeof createHttpClient === "function";

  if (!runtimeSupportsCreateHttpClient) {
    return jsonResponse(
      {
        connectionStatus: "unsupported_runtime",
        runtimeSupportsCreateHttpClient: false,
        mtlsSucceeded: false,
        httpStatus: null,
        sanitizedProviderResponse: null,
        message:
          "The deployed Supabase Edge Runtime does not expose Deno.createHttpClient(). Direct mTLS with client certificates is unsupported in this runtime; use a dedicated backend proxy (Node.js/Python/Go) that supports TLS client certificates.",
      },
      200
    );
  }

  // 3. Load required secrets from server-side environment only (preferring Base64-encoded PEM secrets)
  const apiKey = (Deno.env.get("HOTELBEDS_API_KEY") || "").trim();
  const apiSecret = (Deno.env.get("HOTELBEDS_API_SECRET") || "").trim();
  const rawCertB64 = Deno.env.get("HOTELBEDS_CLIENT_CERT_B64") || "";
  const rawKeyB64 = Deno.env.get("HOTELBEDS_CLIENT_KEY_B64") || "";

  const missingSecrets: string[] = [];
  if (!apiKey) missingSecrets.push("HOTELBEDS_API_KEY");
  if (!apiSecret) missingSecrets.push("HOTELBEDS_API_SECRET");
  if (!rawCertB64) missingSecrets.push("HOTELBEDS_CLIENT_CERT_B64");
  if (!rawKeyB64) missingSecrets.push("HOTELBEDS_CLIENT_KEY_B64");

  if (missingSecrets.length > 0) {
    return jsonResponse(
      {
        connectionStatus: "missing_secrets",
        runtimeSupportsCreateHttpClient: true,
        clientOptionMode: null,
        mtlsSucceeded: false,
        httpStatus: null,
        missingSecrets,
        sanitizedProviderResponse: null,
        message:
          "One or more required Supabase Edge Function secrets are not configured. Set HOTELBEDS_CLIENT_CERT_B64 and HOTELBEDS_CLIENT_KEY_B64 as Base64-encoded single-line secrets.",
      },
      500
    );
  }

  // 4. Safely decode Base64 and validate PEM boundaries (never expose contents)
  const decodedCert = decodeBase64Utf8(rawCertB64);
  const decodedKey = decodeBase64Utf8(rawKeyB64);

  if (!decodedCert.ok || !decodedKey.ok) {
    return jsonResponse(
      {
        connectionStatus: "invalid_pem",
        runtimeSupportsCreateHttpClient: true,
        clientOptionMode: null,
        mtlsSucceeded: false,
        httpStatus: null,
        certBase64Valid: decodedCert.ok,
        keyBase64Valid: decodedKey.ok,
        sanitizedProviderResponse: {
          certDecodeReason: decodedCert.ok ? "ok" : decodedCert.reason,
          keyDecodeReason: decodedKey.ok ? "ok" : decodedKey.reason,
        },
        message:
          "Failed to Base64-decode HOTELBEDS_CLIENT_CERT_B64 or HOTELBEDS_CLIENT_KEY_B64. Ensure both secrets are valid Base64-encoded UTF-8 PEM files.",
      },
      400
    );
  }

  const cert = normalizePem(decodedCert.value);
  const key = normalizePem(decodedKey.value);
  const certPemValid = hasValidPemBoundaries(cert, "CERTIFICATE");
  const keyIsEncryptedPkcs8 = key.includes("-----BEGIN ENCRYPTED PRIVATE KEY-----");
  const keyPemValid = !keyIsEncryptedPkcs8 && hasValidPemBoundaries(key, "PRIVATE KEY");

  if (!certPemValid || !keyPemValid) {
    return jsonResponse(
      {
        connectionStatus: "invalid_pem",
        runtimeSupportsCreateHttpClient: true,
        clientOptionMode: null,
        mtlsSucceeded: false,
        httpStatus: null,
        certBase64Valid: true,
        keyBase64Valid: true,
        certPemValid,
        keyPemValid,
        keyIsEncryptedPkcs8,
        sanitizedProviderResponse: null,
        message: keyIsEncryptedPkcs8
          ? "Private key appears to be encrypted PKCS#8. Provide an unencrypted PKCS#8 PEM private key."
          : "Decoded certificate or private key does not match expected PEM boundaries (CERTIFICATE / unencrypted PKCS#8 PRIVATE KEY).",
      },
      400
    );
  }

  // 5. Configure mTLS HTTP client (supports Deno 2.x cert/key and Deno 1.x certChain/privateKey)
  let client: any = null;
  let clientOptionMode: "cert_key" | "certChain_privateKey" | null = null;
  try {
    try {
      client = createHttpClient({ cert, key });
      clientOptionMode = "cert_key";
    } catch (_modernErr) {
      client = createHttpClient({ certChain: cert, privateKey: key });
      clientOptionMode = "certChain_privateKey";
    }
  } catch (clientErr: any) {
    const safeMsg = sanitizeText(String(clientErr?.message || "Failed to initialize mTLS client."), [
      apiKey,
      apiSecret,
    ]);
    return jsonResponse(
      {
        connectionStatus: "mtls_client_init_failed",
        runtimeSupportsCreateHttpClient: true,
        mtlsSucceeded: false,
        httpStatus: null,
        sanitizedProviderResponse: safeMsg,
        message: "Unable to create mTLS HTTP client with the supplied certificate and private key.",
      },
      500
    );
  }

  // 6. Generate Hotelbeds SHA-256 signature & send minimal status request
  try {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await computeSha256Hex(`${apiKey}${apiSecret}${timestamp}`);

    const upstreamRes = await fetch(HOTELBEDS_MTLS_TEST_URL, {
      method: "GET",
      // @ts-ignore: Deno-specific HttpClient extension for mTLS
      client,
      headers: {
        Accept: "application/json",
        "Api-key": apiKey,
        "X-Signature": signature,
      },
    });

    const rawBody = await upstreamRes.text();
    let sanitizedProviderResponse: unknown = null;

    try {
      const parsed = JSON.parse(rawBody);
      sanitizedProviderResponse = {
        status: typeof parsed?.status === "string" ? parsed.status : undefined,
        auditData: parsed?.auditData
          ? {
              processTime: parsed.auditData.processTime,
              timestamp: parsed.auditData.timestamp,
            }
          : undefined,
        error: parsed?.error
          ? {
              code: parsed.error.code,
              message: sanitizeText(String(parsed.error.message || ""), [apiKey, apiSecret, signature]),
            }
          : undefined,
      };
    } catch {
      sanitizedProviderResponse = sanitizeText(rawBody, [apiKey, apiSecret, signature]);
    }

    const mtlsSucceeded = upstreamRes.status !== 400 && upstreamRes.status !== 495 && upstreamRes.status !== 496 && upstreamRes.ok;

    return jsonResponse(
      {
        connectionStatus: upstreamRes.ok ? "ok" : "http_error",
        runtimeSupportsCreateHttpClient: true,
        clientOptionMode,
        mtlsSucceeded,
        httpStatus: upstreamRes.status,
        sanitizedProviderResponse,
      },
      200
    );
  } catch (err: any) {
    const safeMsg = sanitizeText(String(err?.message || "mTLS request failed."), [
      apiKey,
      apiSecret,
    ]);
    return jsonResponse(
      {
        connectionStatus: "mtls_error",
        runtimeSupportsCreateHttpClient: true,
        clientOptionMode,
        mtlsSucceeded: false,
        httpStatus: null,
        sanitizedProviderResponse: safeMsg,
        message: "Failed to complete mTLS request to the Hotelbeds test endpoint.",
      },
      502
    );
  } finally {
    if (client && typeof client.close === "function") {
      try {
        client.close();
      } catch {
        // Ignore close errors
      }
    }
  }
});
