import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { configuration, failure, NO_STORE } from "./auth";
import { inquiry } from "./inquiries";

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

const contentKeys = ["title", "description", "purpose", "propertyType", "priceNaira", "negotiable", "state", "city", "neighbourhood", "exactAddress", "showExactAddress", "rentPeriod", "bedrooms", "bathrooms", "toilets", "furnishing", "parkingSpaces", "floorAreaSqm", "plotSizeSqm", "titleDocumentType"];

function fields(value: unknown, keys: string[]) {
  if (!object(value))
    throw new Error("Invalid staff response");
  return Object.fromEntries(keys.map(key => {
    const item = value[key];
    if (item !== null && !["string", "boolean", "number"].includes(typeof item))
      throw new Error("Invalid staff field");
    return [key, item];
  }));
}

function project(value: unknown, operation: "dashboard" | "preview") {
  if (!object(value))
    throw new Error("Invalid staff data");
  if (operation === "dashboard") {
    const countsByStatus = fields(value.countsByStatus, ["DRAFT", "PENDING_REVIEW", "PUBLISHED", "UNDER_OFFER", "CLOSED"]);
    if (Object.values(countsByStatus).some(count => !Number.isSafeInteger(count) || Number(count) < 0) || !Number.isSafeInteger(value.rejectedCount) || Number(value.rejectedCount) < 0 || !Array.isArray(value.latestInquiries) || value.latestInquiries.length > 2)
      throw new Error("Invalid dashboard");
    return { countsByStatus, rejectedCount: value.rejectedCount, latestInquiries: value.latestInquiries.map(inquiry) };
  }
  if (value.isPreview !== true || !["DRAFT", "PENDING_REVIEW", "PUBLISHED", "UNDER_OFFER", "CLOSED", "ARCHIVED"].includes(String(value.status)) || !Array.isArray(value.gallery) || value.gallery.length > 15 || !Array.isArray(value.amenities) || value.conceptNotice !== "Concept project: listings are fictional")
    throw new Error("Invalid preview");
  return {
    status: value.status, isPreview: true, reference: fields(value, ["reference"]).reference, conceptNotice: value.conceptNotice,
    content: fields(value.content, contentKeys), agent: fields(value.agent, ["name", "phone", "photoUrl", "biography"]),
    gallery: value.gallery.map(image => fields(image, ["id", "url", "width", "height", "position", "isCover", "caption", "altText"])),
    amenities: value.amenities.map(amenity => fields(amenity, ["id", "name", "iconKey"]))
  };
}

export async function handleStaffRead(request: NextRequest, operation: "dashboard" | "preview", id?: string) {
  let config: ReturnType<typeof configuration>;
  try {
    config = configuration();
  } catch {
    return failure(503, "SERVICE_UNAVAILABLE", "Server transport is not configured.");
  }
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== config.origin) || (site && !["same-origin", "none"].includes(site)))
    return failure(403, "CSRF_REJECTED", "Request origin could not be verified.");
  if (request.nextUrl.search || (operation === "preview" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id ?? "")))
    return failure(400, "INVALID_REQUEST", "Invalid request parameters.");
  const occurrences = (request.headers.get("cookie") ?? "").split(";").filter(part => part.trim().split("=", 1)[0] === config.cookie).length;
  if (occurrences > 1)
    return failure(400, "INVALID_REQUEST", "Ambiguous session cookie.");
  const token = request.cookies.get(config.cookie)?.value, headers = new Headers({ "X-BFF-Key": config.key });
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token))
    headers.set("Authorization", `Bearer ${token}`);
  try {
    const path = operation === "dashboard" ? "/agent/dashboard" : `/properties/${id}/preview`;
    const upstream = await fetch(config.api + "/api/v1" + path, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
    const json: unknown = await upstream.json();
    if (!object(json))
      throw new Error("Invalid response");
    let payload;
    if (!upstream.ok) {
      if (!object(json.error) || json.error.status !== upstream.status || !Array.isArray(json.error.fields))
        throw new Error("Invalid error");
      payload = { error: { ...fields(json.error, ["status", "code", "message", "requestId"]), fields: json.error.fields.map(item => fields(item, ["path", "code", "message"])) } };
    } else {
      if (upstream.status !== 200)
        throw new Error("Invalid status");
      payload = { data: project(json.data, operation) };
    }
    const response = NextResponse.json(payload, { status: upstream.status, headers: { ...NO_STORE, ...(operation === "preview" ? { "X-Robots-Tag": "noindex, nofollow" } : {}) } });
    if (upstream.status === 401)
      response.cookies.set(config.cookie, "", { httpOnly: true, secure: config.secure, sameSite: "strict", path: "/", expires: new Date(0), maxAge: 0 });
    return response;
  } catch {
    return failure(502, "UPSTREAM_ERROR", "Staff service is unavailable.");
  }
}
