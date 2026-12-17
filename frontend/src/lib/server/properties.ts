import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { boundedBody, configuration, failure, NO_STORE } from "./auth";
import { forwardResourceVersionRequest, forwardResourceVersionResponse } from "../resource-version";

type Operation = "list" | "create" | "read" | "edit" | "duplicate" | "submit" | "status" | "adminList" | "adminRead" | "moderate" | "badges" | "owner" | "delete";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const contentKeys = ["title", "description", "purpose", "propertyType", "priceNaira", "negotiable", "state", "city", "neighbourhood", "exactAddress", "showExactAddress", "rentPeriod", "bedrooms", "bathrooms", "toilets", "furnishing", "parkingSpaces", "floorAreaSqm", "plotSizeSqm", "titleDocumentType"];

const scalarKeys = ["id", "ownerId", "reference", "version", "etag", "status", "canPermanentlyDelete", "slug", "publishedAt", "submittedAt", "archivedAt", "rejectionReason", "verified", "verifiedById", "verifiedAt", "featured", "featuredAt", "viewCount", "createdAt", "updatedAt"];

function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }

export function project(value: unknown) {
  if (!object(value) || typeof value.id !== "string" || !uuid.test(value.id) || !(["DRAFT", "PENDING_REVIEW", "PUBLISHED", "UNDER_OFFER", "CLOSED", "ARCHIVED"] as unknown[]).includes(value.status) || !object(value.content) ||
    !Array.isArray(value.amenityIds) || !value.amenityIds.every(id => typeof id === "string" && uuid.test(id)) ||
    !Array.isArray(value.amenities) || !Array.isArray(value.missingRequirements) ||
    !Array.isArray(value.gallery) || value.gallery.length > 15 ||
    (value.canPermanentlyDelete !== undefined && typeof value.canPermanentlyDelete !== "boolean"))
    return null;
  const gallery = value.gallery.map(item => object(item) &&
    ["id", "assetId", "url", "caption", "altText"].every(key => typeof item[key] === "string") &&
    ["width", "height", "position"].every(key => typeof item[key] === "number") && typeof item.isCover === "boolean"
    ? Object.fromEntries(["id", "assetId", "url", "width", "height", "position", "isCover", "caption", "altText"].map(key => [key, item[key]])) : null);
  if (gallery.includes(null))
    return null;
  const scalars = Object.fromEntries(scalarKeys.map(key => [key, value[key]]));
  // A frontend deployed before its backend keeps deletion hidden during version skew.
  scalars.canPermanentlyDelete = value.canPermanentlyDelete === true;
  if (Object.values(scalars).some(item => item !== null && !["string", "number", "boolean"].includes(typeof item)))
    return null;
  const content = Object.fromEntries(contentKeys.map(key => [key, (value.content as Record<string, unknown>)[key]]));
  if (Object.values(content).some(item => item !== null && !["string", "number", "boolean"].includes(typeof item)))
    return null;
  const amenities = value.amenities.map(item => object(item) && typeof item.id === "string" && typeof item.name === "string" && (item.iconKey === null || typeof item.iconKey === "string") && typeof item.isActive === "boolean"
    ? { id: item.id, name: item.name, iconKey: item.iconKey, isActive: item.isActive } : null);
  const missingRequirements = value.missingRequirements.map(item => object(item) && ["path", "code", "message"].every(key => typeof item[key] === "string")
    ? { path: item.path, code: item.code, message: item.message } : null);
  if (amenities.includes(null) || missingRequirements.includes(null))
    return null;
  return { ...scalars, content, gallery, amenityIds: value.amenityIds, amenities, missingRequirements };
}

export async function handleProperties(request: NextRequest, operation: Operation, id?: string) {
  let config: ReturnType<typeof configuration>;
  try {
    config = configuration();
  } catch {
    return failure(503, "SERVICE_UNAVAILABLE", "Server transport is not configured.");
  }
  const remove = operation === "delete";
  const mutate = ["create", "edit", "duplicate", "submit", "status", "moderate", "badges", "owner"].includes(operation) || remove;
  const list = operation === "list" || operation === "adminList";
  const admin = ["adminList", "adminRead", "moderate", "badges", "owner"].includes(operation);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== config.origin) || (site && !["same-origin", "none"].includes(site)) ||
    (mutate && (origin !== config.origin || request.headers.get("x-prime-haven-csrf") !== "1")))
    return failure(403, "CSRF_REJECTED", "Request origin could not be verified.");
  if (id !== undefined && !uuid.test(id))
    return failure(400, "INVALID_REQUEST", "Invalid property identifier.");
  const query = request.nextUrl.searchParams;
  if (!list && request.nextUrl.search)
    return failure(400, "INVALID_REQUEST", "Query parameters are not supported.");
  const allowed = admin ? ["page", "pageSize", "status", "ownerId", "verified", "featured", "sort"] : ["page", "pageSize", "status", "rejectedOnly", "sort"];
  for (const key of query.keys())
    if (!allowed.includes(key) || query.getAll(key).length !== 1)
      return failure(400, "INVALID_REQUEST", "Invalid query parameters.");
  if (mutate && !remove && request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    return failure(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json.");
  const occurrences = (request.headers.get("cookie") ?? "").split(";").filter(part => part.trim().split("=", 1)[0] === config.cookie).length;
  if (occurrences > 1)
    return failure(400, "INVALID_REQUEST", "Ambiguous session cookie.");
  const token = request.cookies.get(config.cookie)?.value;
  const headers = new Headers({ "X-BFF-Key": config.key });
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token))
    headers.set("Authorization", `Bearer ${token}`);
  if (["edit", "submit", "status", "moderate", "badges", "owner", "delete"].includes(operation))
    forwardResourceVersionRequest(request, headers);
  let body: string | undefined;
  try {
    if (mutate && !remove)
      body = await boundedBody(request, 32768);
    if (remove && request.body && (await boundedBody(request, 32768)).length)
      return failure(400, "INVALID_REQUEST", "Deletion does not accept a body.");
  } catch (error) {
    return failure(error instanceof RangeError ? 413 : 400, error instanceof RangeError ? "PAYLOAD_TOO_LARGE" : "INVALID_REQUEST", "Invalid request body.");
  }
  if (mutate) {
    headers.set("Origin", config.origin);
    headers.set("X-Prime-Haven-CSRF", "1");
    headers.set("Content-Type", "application/json");
  }
  const path = (admin ? "/api/v1/admin/properties" : "/api/v1/agent/properties") + (id ? `/${id}` : "") + (["badges", "owner"].includes(operation) ? `/${operation}` : operation === "duplicate" ? "/duplicates" : operation === "submit" ? "/submissions" : ["status", "moderate"].includes(operation) ? "/status" : "") +
    (list && query.size ? `?${query.toString()}` : "");
  let upstream: Response;
  try {
    upstream = await fetch(config.api + path, {
      method: remove ? "DELETE" : ["edit", "status", "moderate", "badges", "owner"].includes(operation) ? "PATCH" : mutate ? "POST" : "GET",
      headers, body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000)
    });
  } catch {
    return failure(502, "UPSTREAM_ERROR", "Property service is unavailable.");
  }
  if (remove && upstream.status === 204)
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  const json: unknown = await upstream.json().catch(() => null);
  if (!object(json))
    return failure(502, "UPSTREAM_ERROR", "Invalid property response.");
  if (!upstream.ok) {
    if (!object(json.error))
      return failure(502, "UPSTREAM_ERROR", "Invalid property response.");
    const response = NextResponse.json({ error: json.error }, { status: upstream.status, headers: NO_STORE });
    if (upstream.status === 401)
      response.cookies.set(config.cookie, "", { httpOnly: true, secure: config.secure, sameSite: "strict", path: "/", expires: new Date(0), maxAge: 0 });
    return response;
  }
  if (upstream.status !== (["create", "duplicate"].includes(operation) ? 201 : 200))
    return failure(502, "UPSTREAM_ERROR", "Invalid property response.");
  let payload;
  if (list) {
    if (!Array.isArray(json.data) || !object(json.pagination))
      return failure(502, "UPSTREAM_ERROR", "Invalid property response.");
    const data = json.data.map(project);
    const pagination = Object.fromEntries(["page", "pageSize", "total", "totalPages"].map(key => [key, (json.pagination as Record<string, unknown>)[key]]));
    if (data.includes(null) || Object.values(pagination).some(value => typeof value !== "number" || !Number.isSafeInteger(value)))
      return failure(502, "UPSTREAM_ERROR", "Invalid property response.");
    payload = { data, pagination };
  } else {
    const archived = operation === "status" && object(json.data) && json.data.id === id && json.data.status === "ARCHIVED";
    const data = archived ? { id, status: "ARCHIVED" } : project(json.data);
    if (!data)
      return failure(502, "UPSTREAM_ERROR", "Invalid property response.");
    payload = { data };
  }
  const response = NextResponse.json(payload, { status: upstream.status, headers: NO_STORE });
  if (!list) {
    forwardResourceVersionResponse(upstream, response);
    const etag = upstream.headers.get("etag");
    if (etag)
      response.headers.set("ETag", etag);
    if (upstream.status === 201 && object(json.data))
      response.headers.set("Location", `/api/v1/agent/properties/${json.data.id}`);
  }
  return response;
}
