import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { boundedBody, configuration, failure, NO_STORE } from "./auth";
import { addTrustedRateLimitClientIp } from "./rate-limit-identity";

type Operation = "search" | "detail" | "similar" | "views" | "settings" | "amenities" | "sitemap";

const searchKeys = ["page", "pageSize", "purpose", "state", "location", "propertyType", "minPriceNaira", "maxPriceNaira", "minBedrooms", "minBathrooms", "amenityId", "q", "verifiedOnly", "featuredOnly", "id", "sort"];

const cardKeys = ["id", "reference", "slug", "title", "purpose", "propertyType", "priceNaira", "rentPeriod", "negotiable", "state", "city", "neighbourhood", "bedrooms", "bathrooms", "toilets", "furnishing", "parkingSpaces", "floorAreaSqm", "plotSizeSqm", "status", "verified", "featured", "publishedAt"];

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function fields(input: unknown, required: string[], optional: string[] = []) {
  if (!object(input) || required.some(key => !(key in input)))
    throw new Error("Invalid public response");
  const result: Record<string, unknown> = {};
  for (const key of [...required, ...optional])
    if (key in input) {
      const value = input[key];
      if (value !== null && !["string", "number", "boolean"].includes(typeof value))
        throw new Error("Invalid public field");
      result[key] = value;
    }
  return result;
}

function image(input: unknown) { return fields(input, ["id", "url", "width", "height", "position", "isCover", "caption", "altText"]); }

function card(input: unknown) {
  if (!object(input) || !["PUBLISHED", "UNDER_OFFER"].includes(String(input.status)))
    throw new Error("Invalid public property");
  return { ...fields(input, cardKeys.filter(key => !["bedrooms", "bathrooms", "toilets", "furnishing", "parkingSpaces", "floorAreaSqm", "plotSizeSqm"].includes(key)), cardKeys), coverImage: image(input.coverImage) };
}

function array(input: unknown, maximum: number, project: (input: unknown) => unknown) {
  if (!Array.isArray(input) || input.length > maximum)
    throw new Error("Invalid public collection");
  return input.map(project);
}

function project(operation: Operation, input: unknown) {
  if (!object(input))
    throw new Error("Invalid public response");
  const data = input.data;
  if (["search", "amenities", "sitemap"].includes(operation)) {
    const pagination = fields(input.pagination, ["page", "pageSize", "total", "totalPages"]);
    if (Object.values(pagination).some(value => typeof value !== "number" || !Number.isSafeInteger(value) || value < 0))
      throw new Error("Invalid pagination");
    return {
      data: array(data, operation === "search" ? 12 : 50, operation === "search" ? card : operation === "amenities"
        ? item => fields(item, ["id", "name", "iconKey", "isActive"]) : item => fields(item, ["slug", "updatedAt"])), pagination
    };
  }
  if (operation === "similar")
    return { data: array(data, 4, card) };
  if (operation === "views")
    return { data: fields(data, ["viewCount"]) };
  if (!object(data))
    throw new Error("Invalid public data");
  if (operation === "settings") {
    if (typeof data.featuredPropertyCount !== "number" || !Number.isInteger(data.featuredPropertyCount) || data.featuredPropertyCount < 0 || data.featuredPropertyCount > 6)
      throw new Error("Invalid featured property count");
    return {
      data: {
        ...fields(data, ["contactEmail", "phone", "whatsappNumber", "address", "updatedAt"]),
        featuredPropertyCount: data.featuredPropertyCount, socialLinks: array(data.socialLinks, 10, item => fields(item, ["label", "url"]))
      }
    };
  }
  if (data.availability === "UNAVAILABLE")
    return { data: { availability: "UNAVAILABLE", noindex: true, message: "This property is unavailable." } };
  return {
    data: {
      ...card(data), ...fields(data, ["description", "viewCount", "conceptNotice"], ["exactAddress", "titleDocumentType"]),
      images: array(data.images, 15, image), amenities: array(data.amenities, 200, item => fields(item, ["id", "name", "iconKey"])),
      agent: fields(data.agent, ["name", "phone", "photoUrl", "biography"])
    }
  };
}

// Fixed-path, credential-free public data access, also reusable by future server rendering.
export async function fetchDiscovery(operation: Operation, query = new URLSearchParams(), slug?: string, request?: NextRequest) {
  const config = configuration();
  const keys = operation === "search" ? searchKeys : ["amenities", "sitemap"].includes(operation) ? ["page", "pageSize"] : [];
  if (query.toString().length > 8192)
    return failure(400, "INVALID_REQUEST", "Query is too large.");
  for (const key of query.keys())
    if (!keys.includes(key) || (!["amenityId", "id"].includes(key) && query.getAll(key).length !== 1))
      return failure(400, "INVALID_REQUEST", "Invalid query parameters.");
  if (["detail", "similar", "views"].includes(operation) && (!slug || slug.length > 150 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)))
    return failure(404, "NOT_FOUND", "Property not found.");
  const path = operation === "search" ? "/properties" : ["settings", "amenities", "sitemap"].includes(operation) ? `/${operation}`
    : `/properties/${encodeURIComponent(slug!)}${operation === "detail" ? "" : `/${operation}`}`;
  const headers = new Headers({ "X-BFF-Key": config.key });
  // Only the incoming route request can supply a trusted Vercel client address.
  if (operation === "views" && request)
    addTrustedRateLimitClientIp(request, headers);
  if (operation === "views") {
    headers.set("Origin", config.origin);
    headers.set("X-Prime-Haven-CSRF", "1");
    headers.set("Content-Type", "application/json");
  }
  const upstream = await fetch(`${config.api}/api/v1/public${path}${query.size ? `?${query.toString()}` : ""}`, {
    method: operation === "views" ? "POST" : "GET", headers, ...(operation === "views" ? { body: "{}" } : {}),
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!upstream.ok) {
    const status = [400, 403, 404, 413, 415, 422, 429, 500, 503].includes(upstream.status) ? upstream.status : 502;
    const json: unknown = await upstream.json().catch(() => null);
    if (!object(json) || !object(json.error) || json.error.status !== status || typeof json.error.code !== "string" ||
      !/^[A-Z_]{1,80}$/.test(json.error.code) || typeof json.error.message !== "string" || json.error.message.length > 500 || typeof json.error.requestId !== "string")
      throw new Error("Invalid discovery error");
    const response = NextResponse.json({
      error: {
        ...fields(json.error, ["status", "code", "message", "requestId"]),
        fields: array(json.error.fields, 250, item => fields(item, ["path", "code", "message"]))
      }
    }, { status, headers: NO_STORE });
    if (status === 429 && upstream.headers.get("retry-after"))
      response.headers.set("Retry-After", upstream.headers.get("retry-after")!);
    return response;
  }
  if (upstream.status !== 200)
    throw new Error("Invalid discovery response");
  const payload = project(operation, await upstream.json());
  const response = NextResponse.json(payload, { headers: NO_STORE });
  if (operation === "detail" && object(payload.data) && payload.data.availability === "UNAVAILABLE")
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export async function handleDiscovery(request: NextRequest, operation: Operation, slug?: string) {
  let config: ReturnType<typeof configuration>;
  try {
    config = configuration();
  } catch {
    return failure(503, "SERVICE_UNAVAILABLE", "Server transport is not configured.");
  }
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== config.origin) || (site && !["same-origin", "none"].includes(site)) ||
    (operation === "views" && (origin !== config.origin || request.headers.get("x-prime-haven-csrf") !== "1")))
    return failure(403, "CSRF_REJECTED", "Request origin could not be verified.");
  if (operation === "views") {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      return failure(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json.");
    try {
      const body: unknown = JSON.parse(await boundedBody(request));
      if (!object(body) || Object.keys(body).length)
        return failure(400, "INVALID_REQUEST", "An empty object is required.");
    } catch (error) {
      return failure(error instanceof RangeError ? 413 : 400, "INVALID_REQUEST", "Invalid request body.");
    }
  }
  try {
    return await fetchDiscovery(operation, request.nextUrl.searchParams, slug, request);
  } catch {
    return failure(502, "UPSTREAM_ERROR", "Public discovery is unavailable.");
  }
}
