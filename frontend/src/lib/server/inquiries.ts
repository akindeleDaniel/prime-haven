import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { boundedBody, configuration, failure, NO_STORE } from "./auth";
import { addTrustedRateLimitClientIp } from "./rate-limit-identity";
import { forwardResourceVersionRequest, forwardResourceVersionResponse } from "../resource-version";

type Operation = "submit" | "agentList" | "adminList" | "read" | "status" | "notes" | "addNote" | "notifications" | "retry" | "delete";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function fields(input: unknown, keys: string[]) {
  if (!object(input))
    throw new Error("Invalid inquiry response");
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const value = input[key];
    if (value !== null && !["string", "number", "boolean"].includes(typeof value))
      throw new Error("Invalid inquiry field");
    result[key] = value;
  }
  return result;
}

export function inquiry(value: unknown) {
  if (!object(value) || !["NEW", "CONTACTED", "VIEWING_SCHEDULED", "CLOSED"].includes(String(value.status)))
    throw new Error("Invalid inquiry status");
  return {
    ...fields(value, ["id", "propertyId", "name", "phone", "email", "message", "inquiryType", "preferredViewingDate", "preferredViewingTimeSlot", "consentAcceptedAt", "status", "anonymizedAt", "createdAt", "updatedAt", "etag"]),
    propertySnapshot: value.propertySnapshot === null ? null : fields(value.propertySnapshot, ["title", "slug", "reference"])
  };
}

function note(value: unknown) {
  if (!object(value))
    throw new Error("Invalid note");
  return { ...fields(value, ["id", "body", "createdAt"]), author: fields(value.author, ["id", "name"]) };
}

function notification(value: unknown) { return fields(value, ["id", "recipientKind", "status", "startedAt", "sentAt", "lastErrorCode", "updatedAt"]); }

function collection(input: unknown, maximum: number, project: (value: unknown) => unknown) {
  if (!Array.isArray(input) || input.length > maximum)
    throw new Error("Invalid inquiry collection");
  return input.map(project);
}

export async function handleInquiries(request: NextRequest, operation: Operation, id?: string, notificationId?: string) {
  let config: ReturnType<typeof configuration>;
  try {
    config = configuration();
  } catch {
    return failure(503, "SERVICE_UNAVAILABLE", "Server transport is not configured.");
  }
  const mutation = ["submit", "status", "addNote", "retry", "delete"].includes(operation), publicRequest = operation === "submit";
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== config.origin) || (site && !["same-origin", "none"].includes(site)) ||
    (mutation && (origin !== config.origin || request.headers.get("x-prime-haven-csrf") !== "1")))
    return failure(403, "CSRF_REJECTED", "Request origin could not be verified.");
  if ((id !== undefined && !uuid.test(id)) || (notificationId !== undefined && !uuid.test(notificationId)))
    return failure(400, "INVALID_REQUEST", "Invalid identifier.");
  const query = request.nextUrl.searchParams;
  const allowed = operation === "agentList" || operation === "adminList" ? ["page", "pageSize", "status", "propertyId", "from", "to", "sort", ...(operation === "adminList" ? ["agentId", "inquiryType"] : [])]
    : operation === "notes" ? ["page", "pageSize"] : [];
  if (query.toString().length > 8192)
    return failure(400, "INVALID_REQUEST", "Query is too large.");
  for (const key of query.keys())
    if (!allowed.includes(key) || query.getAll(key).length !== 1)
      return failure(400, "INVALID_REQUEST", "Invalid query parameters.");
  const headers = new Headers({ "X-BFF-Key": config.key });
  addTrustedRateLimitClientIp(request, headers);
  if (!publicRequest) {
    const occurrences = (request.headers.get("cookie") ?? "").split(";").filter(part => part.trim().split("=", 1)[0] === config.cookie).length;
    if (occurrences > 1)
      return failure(400, "INVALID_REQUEST", "Ambiguous session cookie.");
    const token = request.cookies.get(config.cookie)?.value;
    if (token && /^[A-Za-z0-9_-]{43}$/.test(token))
      headers.set("Authorization", `Bearer ${token}`);
  }
  let body: string | undefined;
  if (mutation) {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      return failure(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json.");
    try {
      body = await boundedBody(request);
    } catch (error) {
      return failure(error instanceof RangeError ? 413 : 400, "INVALID_REQUEST", "Invalid request body.");
    }
    headers.set("Content-Type", "application/json");
    headers.set("Origin", config.origin);
    headers.set("X-Prime-Haven-CSRF", "1");
  }
  if (["status", "delete"].includes(operation))
    forwardResourceVersionRequest(request, headers);
  const path = publicRequest ? "/public/inquiries" : operation === "agentList" ? "/agent/inquiries" : operation === "adminList" ? "/admin/inquiries"
    : operation === "delete" ? `/admin/inquiries/${id}` : operation === "notifications" ? `/admin/inquiries/${id}/notifications` : operation === "retry" ? `/admin/inquiries/${id}/notifications/${notificationId}/retries`
      : `/inquiries/${id}${operation === "status" ? "/status" : ["notes", "addNote"].includes(operation) ? "/notes" : ""}`;
  try {
    const upstream = await fetch(config.api + "/api/v1" + path + (query.size ? `?${query.toString()}` : ""), {
      method: operation === "delete" ? "DELETE" : operation === "status" ? "PATCH" : mutation ? "POST" : "GET", headers, body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (operation === "delete" && upstream.status === 204)
      return new NextResponse(null, { status: 204, headers: NO_STORE });
    const json: unknown = await upstream.json();
    if (!object(json))
      throw new Error("Invalid inquiry response");
    let payload: unknown;
    if (!upstream.ok) {
      if (!object(json.error) || json.error.status !== upstream.status)
        throw new Error("Invalid inquiry error");
      payload = { error: { ...fields(json.error, ["status", "code", "message", "requestId"]), fields: collection(json.error.fields, 250, item => fields(item, ["path", "code", "message"])) } };
    } else {
      const expected = ["submit", "addNote"].includes(operation) ? 201 : operation === "retry" ? 202 : 200;
      if (upstream.status !== expected)
        throw new Error("Invalid inquiry response");
      if (["agentList", "adminList", "notes"].includes(operation))
        payload = { data: collection(json.data, 50, operation === "notes" ? note : inquiry), pagination: fields(json.pagination, ["page", "pageSize", "total", "totalPages"]) };
      else if (operation === "submit")
        payload = { data: { ...fields(json.data, ["id"]), status: "NEW", message: "Your inquiry has been received." } };
      else if (operation === "notifications")
        payload = { data: collection(json.data, 3, notification) };
      else
        payload = { data: operation === "retry" ? notification(json.data) : operation === "addNote" ? note(json.data) : inquiry(json.data) };
    }
    const response = NextResponse.json(payload, { status: upstream.status, headers: NO_STORE });
    if (upstream.ok)
      forwardResourceVersionResponse(upstream, response);
    if (upstream.headers.get("etag"))
      response.headers.set("ETag", upstream.headers.get("etag")!);
    if (upstream.status === 429 && upstream.headers.get("retry-after"))
      response.headers.set("Retry-After", upstream.headers.get("retry-after")!);
    if (upstream.status === 401 && !publicRequest)
      response.cookies.set(config.cookie, "", { httpOnly: true, secure: config.secure, sameSite: "strict", path: "/", expires: new Date(0), maxAge: 0 });
    return response;
  } catch {
    return failure(502, "UPSTREAM_ERROR", "Inquiry service is unavailable.");
  }
}
