import { agentProjection } from "./admin-projections";
import "server-only";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { addTrustedRateLimitClientIp } from "./rate-limit-identity";
import { forwardResourceVersionRequest, forwardResourceVersionResponse } from "../resource-version";

type Operation = "profile" | "photo-authorize" | "photo-verify" | "sign-in" | "sign-out" | "me" | "create-agent" | "resend-invitation" | "accept-invitation" | "password-reset-requests" | "password-resets" | "change-password" | "otp-verify" | "otp-resend" | "security" | "otp-setting-request";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Vary": "Cookie" };

export function configuration() {
  const app = new URL(process.env.APP_ORIGIN ?? process.env.SITE_URL ?? "http://localhost:3000");
  const api = new URL(process.env.API_BASE_URL ?? "http://localhost:3001");
  for (const url of [app, api]) {
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.href !== `${url.origin}/` || url.username || url.password ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && loopback && process.env.AUTH_ALLOW_LOCAL_HTTP === "true"))) {
      throw new Error("Authentication origins require HTTPS; explicit HTTP loopback is local-only.");
    }
  }
  const key = process.env.BFF_SHARED_SECRET;
  if (!key || !/^[\x21-\x7e]{32,256}$/.test(key))
    throw new Error("Authentication transport is not configured.");
  return {
    origin: app.origin, api: api.origin, key, secure: app.protocol === "https:",
    cookie: app.protocol === "https:" ? "__Host-ph-session" : "ph-session",
    otpCookie: app.protocol === "https:" ? "__Host-ph-otp" : "ph-otp"
  };
}

export function failure(status: number, code: string, message: string) {
  return NextResponse.json({ error: { status, code, message, fields: [], requestId: randomUUID() } }, { status, headers: NO_STORE });
}

export async function boundedBody(request: NextRequest, maxBytes = 8192): Promise<string> {
  if (!request.body)
    return "{}";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const part = await reader.read();
    if (part.done)
      break;
    bytes += part.value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new RangeError("Body too large.");
    }
    chunks.push(part.value);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
}

function safeMe(value: unknown) {
  if (!value || typeof value !== "object" || !("data" in value))
    return null;
  const user = value.data;
  if (!user || typeof user !== "object")
    return null;
  const obj = user as Record<string, unknown>;
  if (!["id", "name", "email", "phone"].every(key => typeof obj[key] === "string") ||
    !["photoUrl", "biography"].every(key => obj[key] === null || typeof obj[key] === "string") ||
    (obj.role !== "AGENT" && obj.role !== "ADMINISTRATOR"))
    return null;
  return {
    id: obj.id, name: obj.name, email: obj.email, phone: obj.phone,
    role: obj.role, photoUrl: obj.photoUrl, biography: obj.biography
  };
}

export async function handleAuth(request: NextRequest, operation: Operation, agentId?: string): Promise<NextResponse> {
  let config: ReturnType<typeof configuration>;
  try {
    config = configuration();
  } catch {
    return failure(503, "SERVICE_UNAVAILABLE", "Authentication is not configured.");
  }
  const mutate = operation !== "me" && operation !== "security";
  const photo = operation === "photo-authorize" || operation === "photo-verify";
  const adminOperation = operation === "create-agent" || operation === "resend-invitation";
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if ((origin && origin !== config.origin) || (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") ||
    (mutate && (origin !== config.origin || request.headers.get("x-prime-haven-csrf") !== "1"))) {
    return failure(403, "CSRF_REJECTED", "Request origin could not be verified.");
  }
  if (request.nextUrl.search)
    return failure(400, "INVALID_REQUEST", "Query parameters are not supported.");
  if (mutate && request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return failure(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json.");
  }
  const cookieOccurrences = (request.headers.get("cookie") ?? "").split(";").filter(part => part.trim().split("=", 1)[0] === config.cookie).length;
  const cookies = request.cookies.getAll(config.cookie);
  if (cookieOccurrences > 1)
    return failure(400, "INVALID_REQUEST", "Ambiguous session cookie.");
  const candidate = cookies[0]?.value;
  const token = candidate && TOKEN.test(candidate) ? candidate : undefined;
  const otpOccurrences = (request.headers.get("cookie") ?? "").split(";").filter(part => part.trim().split("=", 1)[0] === config.otpCookie).length;
  if (otpOccurrences > 1)
    return failure(400, "INVALID_REQUEST", "Ambiguous verification cookie.");
  const otpCandidate = request.cookies.get(config.otpCookie)?.value;
  const otpToken = otpCandidate && TOKEN.test(otpCandidate) ? otpCandidate : undefined;
  let body: string | Uint8Array<ArrayBuffer> | undefined;
  try {
    if (mutate)
      body = await boundedBody(request);
  } catch (error) {
    return error instanceof RangeError ? failure(413, "PAYLOAD_TOO_LARGE", "Request body is too large.") : failure(400, "INVALID_REQUEST", "Invalid request body.");
  }
  const headers = new Headers({ "X-BFF-Key": config.key });
  addTrustedRateLimitClientIp(request, headers);
  if (otpToken && ["otp-verify", "otp-resend"].includes(operation))
    headers.set("X-OTP-Challenge", otpToken);
  if (["resend-invitation", "profile", "photo-authorize", "photo-verify"].includes(operation))
    forwardResourceVersionRequest(request, headers);
  // No inbound Authorization, Cookie, forwarding headers or caller-selected URL is relayed.
  if (token && !["accept-invitation", "password-reset-requests", "password-resets"].includes(operation))
    headers.set("Authorization", `Bearer ${token}`);
  if (mutate) {
    headers.set("Origin", config.origin);
    headers.set("X-Prime-Haven-CSRF", "1");
    headers.set("Content-Type", "application/json");
  }
  const routePath = operation === "me" || operation === "profile" ? "/me" : operation === "photo-authorize" ? "/me/photo/uploads"
    : operation === "photo-verify" ? `/me/photo/uploads/${agentId ?? ""}/verification`
      : operation === "change-password" ? "/me/password"
        : operation === "security" ? "/me/security"
          : operation === "otp-setting-request" ? "/me/security/otp-requests"
            : operation === "otp-verify" ? "/auth/otp-verifications"
              : operation === "otp-resend" ? "/auth/otp-resends"
                : operation === "create-agent" ? "/admin/agents"
                  : operation === "resend-invitation" ? `/admin/agents/${agentId ?? ""}/invitations`
                    : operation === "accept-invitation" ? "/auth/invitation-acceptances" : `/auth/${operation}`;
  if (operation === "photo-verify" && (!agentId || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(agentId)))
    return failure(400, "INVALID_REQUEST", "Invalid upload identifier.");
  if (operation === "resend-invitation") {
    if (!agentId || !/^[0-9a-f-]{36}$/i.test(agentId))
      return failure(400, "INVALID_REQUEST", "Invalid agent identifier.");
  }
  const path = routePath;
  let upstream: Response;
  try {
    upstream = await fetch(`${config.api}/api/v1${path}`, {
      method: operation === "change-password" ? "PUT" : operation === "profile" ? "PATCH" : mutate ? "POST" : "GET", headers, body,
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(photo ? 30_000 : 15_000)
    });
  } catch (error) {
    return error instanceof Error && error.name === "TimeoutError" ? failure(504, "UPSTREAM_TIMEOUT", "Authentication timed out.") : failure(502, "UPSTREAM_ERROR", "Authentication service is unavailable.");
  }
  let response: NextResponse;
  if (!upstream.ok) {
    const json: unknown = await upstream.json().catch(() => null);
    if (!json || typeof json !== "object" || !("error" in json))
      return failure(502, "UPSTREAM_ERROR", "Invalid authentication response.");
    // Express owns the safe error envelope. Only its error body and Retry-After are forwarded.
    response = NextResponse.json({ error: json.error }, { status: upstream.status, headers: NO_STORE });
    const retry = upstream.headers.get("Retry-After");
    if (upstream.status === 429 && retry && /^\d+$/.test(retry))
      response.headers.set("Retry-After", retry);
  } else if (["sign-out", "accept-invitation", "password-resets", "change-password", "otp-verify"].includes(operation) && upstream.status === 204) {
    response = new NextResponse(null, { status: 204, headers: NO_STORE });
  } else if (operation === "password-reset-requests" && upstream.status === 202) {
    // Fixed public projection; never relay eligibility or provider details.
    response = NextResponse.json({ data: { message: "If eligible, password reset instructions will be sent." } }, { status: 202, headers: NO_STORE });
  } else if ((operation === "sign-in" || operation === "otp-setting-request") && upstream.status === 202) {
    const payload: unknown = await upstream.json().catch(() => null);
    const data = payload && typeof payload === "object" && "data" in payload ? payload.data : null;
    const challenge = upstream.headers.get("X-OTP-Challenge");
    if (!data || typeof data !== "object" || !("verificationRequired" in data) || data.verificationRequired !== true || !challenge || !TOKEN.test(challenge))
      return failure(502, "UPSTREAM_ERROR", "Invalid verification response.");
    response = NextResponse.json({
      data: {
        verificationRequired: true, expiresAt: "expiresAt" in data ? data.expiresAt : null,
        resendAfter: "resendAfter" in data ? data.resendAfter : null
      }
    }, { status: 202, headers: NO_STORE });
    response.cookies.set(config.otpCookie, challenge, { httpOnly: true, secure: config.secure, sameSite: "strict", path: "/", maxAge: 600 });
  } else if (operation === "otp-resend") {
    const payload: unknown = await upstream.json().catch(() => null);
    const data = payload && typeof payload === "object" && "data" in payload ? payload.data : null;
    if (!data || typeof data !== "object" || typeof (data as Record<string, unknown>).resendAfter !== "string")
      return failure(502, "UPSTREAM_ERROR", "Invalid verification response.");
    response = NextResponse.json({ data }, { headers: NO_STORE });
  } else if (operation === "security") {
    const payload: unknown = await upstream.json().catch(() => null);
    const data = payload && typeof payload === "object" && "data" in payload ? payload.data : null;
    if (!data || typeof data !== "object" || typeof (data as Record<string, unknown>).enabled !== "boolean" || typeof (data as Record<string, unknown>).required !== "boolean")
      return failure(502, "UPSTREAM_ERROR", "Invalid security response.");
    response = NextResponse.json({ data }, { headers: NO_STORE });
  } else if (operation === "create-agent" || operation === "resend-invitation") {
    if (upstream.status !== (operation === "create-agent" ? 201 : 202))
      return failure(502, "UPSTREAM_ERROR", "Invalid authentication response.");
    const payload: unknown = await upstream.json().catch(() => null);
    const data = payload && typeof payload === "object" && "data" in payload ? payload.data : null;
    const delivery = operation === "create-agent" && data && typeof data === "object" && "invitationDelivery" in data ? data.invitationDelivery :
      operation === "resend-invitation" && data && typeof data === "object" && "delivery" in data ? data.delivery : null;
    if (!data || typeof data !== "object" || !["PENDING", "SENT", "FAILED"].includes(String(delivery)))
      return failure(502, "UPSTREAM_ERROR", "Invalid authentication response.");
    if (operation === "create-agent") {
      const agent = agentProjection("agent" in data ? data.agent : null);
      if (!agent)
        return failure(502, "UPSTREAM_ERROR", "Invalid authentication response.");
      response = NextResponse.json({ data: { agent, invitationDelivery: delivery } }, { status: upstream.status, headers: NO_STORE });
    } else {
      const agentId = "agentId" in data ? data.agentId : null;
      if (typeof agentId !== "string" || !/^[0-9a-f-]{36}$/i.test(agentId))
        return failure(502, "UPSTREAM_ERROR", "Invalid authentication response.");
      response = NextResponse.json({ data: { agentId, delivery } }, { status: upstream.status, headers: NO_STORE });
    }
  } else if (operation === "photo-authorize") {
    const payload: unknown = await upstream.json().catch(() => null);
    const data = payload && typeof payload === "object" && "data" in payload ? payload.data : null;
    if (upstream.status !== 201 || !data || typeof data !== "object")
      return failure(502, "UPSTREAM_ERROR", "Invalid upload authorization.");
    const value = data as Record<string, unknown>;
    const parameters = value.parameters;
    const fields = parameters && typeof parameters === "object" ? parameters as Record<string, unknown> : null;
    if (typeof value.assetId !== "string" || !/^[0-9a-f-]{36}$/i.test(value.assetId) || typeof value.expiresAt !== "string" ||
      typeof value.uploadUrl !== "string" || !/^https:\/\/api\.cloudinary\.com\/v1_1\/[a-z0-9_-]+\/image\/upload$/i.test(value.uploadUrl) ||
      !fields || fields.public_id !== `profiles/${value.assetId}` && !new RegExp(`^profiles/[0-9a-f-]{36}/${value.assetId}$`, "i").test(String(fields.public_id)) ||
      fields.asset_folder !== "prime-haven/profiles" || fields.overwrite !== "false" || fields.allowed_formats !== "jpg,png,webp" ||
      typeof fields.timestamp !== "string" || !/^\d{10,11}$/.test(fields.timestamp) || typeof fields.api_key !== "string" || !/^\d+$/.test(fields.api_key) ||
      typeof fields.signature !== "string" || !/^[a-f0-9]{64}$/.test(fields.signature))
      return failure(502, "UPSTREAM_ERROR", "Invalid upload authorization.");
    response = NextResponse.json({
      data: {
        assetId: value.assetId, expiresAt: value.expiresAt, uploadUrl: value.uploadUrl,
        parameters: Object.fromEntries(["public_id", "asset_folder", "overwrite", "allowed_formats", "timestamp", "api_key", "signature"].map(key => [key, fields[key]]))
      }
    }, { status: 201, headers: NO_STORE });
  } else {
    const user = safeMe(await upstream.json().catch(() => null));
    if (!user || upstream.status !== 200)
      return failure(502, "UPSTREAM_ERROR", "Invalid authentication response.");
    response = NextResponse.json({ data: user }, { headers: NO_STORE });
    const etag = upstream.headers.get("ETag");
    if (etag)
      response.headers.set("ETag", etag);
  }
  if (operation === "create-agent" && upstream.ok && upstream.headers.get("etag"))
    response.headers.set("ETag", upstream.headers.get("etag")!);
  if (upstream.ok)
    forwardResourceVersionResponse(upstream, response);
  const cookieOptions = { httpOnly: true, secure: config.secure, sameSite: "strict" as const, path: "/" };
  if ((operation === "sign-in" || operation === "otp-verify") && upstream.status === 200) {
    const created = upstream.headers.get("X-Session-Token");
    const expires = new Date(upstream.headers.get("X-Session-Expires") ?? "");
    if (!created || !TOKEN.test(created) || !Number.isFinite(expires.getTime()) || expires.getTime() <= Date.now() || expires.getTime() > Date.now() + 7 * 86400_000 + 60_000) {
      return failure(502, "UPSTREAM_ERROR", "Invalid authentication response.");
    }
    response.cookies.set(config.cookie, created, { ...cookieOptions, expires });
  }
  if (operation === "otp-verify" && upstream.ok)
    response.cookies.set(config.otpCookie, "", { ...cookieOptions, expires: new Date(0), maxAge: 0 });
  if (operation === "sign-out" && upstream.status === 204)
    response.cookies.set(config.otpCookie, "", { ...cookieOptions, expires: new Date(0), maxAge: 0 });
  if ((["sign-out", "password-resets", "change-password"].includes(operation) && upstream.status === 204) || (operation === "otp-verify" && upstream.status === 204) || upstream.status === 401 && (["me", "sign-out", "profile", "photo-authorize", "photo-verify", "security", "otp-setting-request"].includes(operation) || adminOperation || operation === "change-password")) {
    response.cookies.set(config.cookie, "", { ...cookieOptions, expires: new Date(0), maxAge: 0 });
  }
  return response;
}
