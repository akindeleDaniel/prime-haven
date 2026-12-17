import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { boundedBody, configuration, failure, NO_STORE } from "./auth";
import { object, adminProjection } from "./admin-projections";
import { forwardResourceVersionRequest, forwardResourceVersionResponse } from "../resource-version";

type Resource = "agents" | "settings" | "amenities" | "audit-logs";

export async function handleAdmin(request: NextRequest, resource: Resource, id?: string, accountStatus = false, deletionPreview = false, privateDraftRecovery = false) {
  let config: ReturnType<typeof configuration>;
  try {
    config = configuration();
  } catch {
    return failure(503, "SERVICE_UNAVAILABLE", "Server transport is not configured.");
  }
  const mutate = request.method !== "GET", list = !id && resource !== "settings" && !mutate;
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== config.origin) || (site && !["same-origin", "none"].includes(site)) || (mutate && (origin !== config.origin || request.headers.get("x-prime-haven-csrf") !== "1")))
    return failure(403, "CSRF_REJECTED", "Request origin could not be verified.");
  if (id !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    return failure(400, "INVALID_REQUEST", "Invalid resource identifier.");
  if (!list && request.nextUrl.search)
    return failure(400, "INVALID_REQUEST", "Query parameters are not supported.");
  const allowed = resource === "agents" ? ["page", "pageSize", "accountStatus", "activated", "sort"] : resource === "amenities" ? ["page", "pageSize", "isActive"] : ["page", "pageSize", "actorId", "action", "subjectType", "subjectReference", "from", "to", "sort"];
  for (const key of request.nextUrl.searchParams.keys())
    if (!allowed.includes(key) || request.nextUrl.searchParams.getAll(key).length !== 1)
      return failure(400, "INVALID_REQUEST", "Invalid query parameters.");
  if (mutate && request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    return failure(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json.");
  if ((request.headers.get("cookie") ?? "").split(";").filter(part => part.trim().split("=", 1)[0] === config.cookie).length > 1)
    return failure(400, "INVALID_REQUEST", "Ambiguous session cookie.");
  const token = request.cookies.get(config.cookie)?.value, headers = new Headers({ "X-BFF-Key": config.key });
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token))
    headers.set("Authorization", `Bearer ${token}`);
  let body: string | undefined;
  if (mutate) {
    headers.set("Origin", config.origin);
    headers.set("X-Prime-Haven-CSRF", "1");
    headers.set("Content-Type", "application/json");
    forwardResourceVersionRequest(request, headers);
    try {
      body = await boundedBody(request, resource === "settings" ? 32768 : 8192);
    } catch (error) {
      return failure(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "PAYLOAD_TOO_LARGE" : "INVALID_REQUEST", "Invalid request body.");
    }
  }
  const path = `/api/v1/admin/${resource}${id ? `/${id}` : ""}${accountStatus ? "/account-status" : ""}${deletionPreview ? "/deletion-preview" : ""}${privateDraftRecovery ? "/private-drafts/reassign" : ""}${list ? request.nextUrl.search : ""}`;
  let upstream: Response;
  try {
    upstream = await fetch(config.api + path, { method: request.method, headers, body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
  } catch {
    return failure(502, "UPSTREAM_ERROR", "Administration service is unavailable.");
  }
  const json: unknown = await upstream.json().catch(() => null);
  if (!object(json))
    return failure(502, "UPSTREAM_ERROR", "Invalid administration response.");
  if (!upstream.ok) {
    if (!object(json.error))
      return failure(502, "UPSTREAM_ERROR", "Invalid administration response.");
    const response = NextResponse.json({ error: json.error }, { status: upstream.status, headers: NO_STORE });
    if (upstream.status === 401)
      response.cookies.set(config.cookie, "", { httpOnly: true, secure: config.secure, sameSite: "strict", path: "/", expires: new Date(0), maxAge: 0 });
    return response;
  }
  if (upstream.status !== (request.method === "POST" ? 201 : 200))
    return failure(502, "UPSTREAM_ERROR", "Invalid administration response.");
  let payload;
  if (list) {
    if (!Array.isArray(json.data) || !object(json.pagination))
      return failure(502, "UPSTREAM_ERROR", "Invalid administration response.");
    const data = json.data.map(row => adminProjection(row, resource));
    const pagination = Object.fromEntries(["page", "pageSize", "total", "totalPages"].map(key => [key, (json.pagination as Record<string, unknown>)[key]]));
    if (data.includes(null) || Object.values(pagination).some(value => typeof value !== "number" || !Number.isSafeInteger(value)))
      return failure(502, "UPSTREAM_ERROR", "Invalid administration response.");
    payload = { data, pagination };
  } else if (resource === "amenities" && deletionPreview) {
    const data = adminProjection(json.data, resource);
    const source = json.data as Record<string, unknown> | null;
    if (!data || !source || !Number.isSafeInteger(source.propertyCount) || !Number.isSafeInteger(source.publishedCount) ||
      Number(source.propertyCount) < 0 || Number(source.publishedCount) < 0 || Number(source.publishedCount) > Number(source.propertyCount))
      return failure(502, "UPSTREAM_ERROR", "Invalid administration response.");
    payload = { data: { ...data, propertyCount: source.propertyCount, publishedCount: source.publishedCount } };
  } else if (resource === "amenities" && request.method === "DELETE") {
    const source = json.data;
    if (!object(source) || typeof source.id !== "string" || !Number.isSafeInteger(source.propertyCount) || !Number.isSafeInteger(source.publishedCount))
      return failure(502, "UPSTREAM_ERROR", "Invalid administration response.");
    payload = { data: { id: source.id, propertyCount: source.propertyCount, publishedCount: source.publishedCount } };
  } else {
    const data = adminProjection(json.data, resource);
    if (!data)
      return failure(502, "UPSTREAM_ERROR", "Invalid administration response.");
    payload = { data };
  }
  const response = NextResponse.json(payload, { status: upstream.status, headers: NO_STORE });
  if (!list)
    forwardResourceVersionResponse(upstream, response);
  const etag = upstream.headers.get("etag");
  if (!list && etag)
    response.headers.set("ETag", etag);
  return response;
}
