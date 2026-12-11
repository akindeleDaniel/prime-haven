import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { RequestHandler, Request } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import type { UserRole } from "../generated/prisma/client.js";
import type { Environment } from "../config/environment.js";
import { prisma } from "../db/prisma.js";
import { ApiError } from "../http/errors.js";
import { type AuthService, type CurrentUser } from "./service.js";

export type RateLimitFactory = (limit?: number, windowMs?: number) => RequestHandler;

export function bearer(request: Request): string | undefined {
  const value = request.get("Authorization");
  if (!value)
    return undefined;
  if (!/^Bearer [A-Za-z0-9_-]{43}$/.test(value))
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required.");
  return value.slice(7);
}

export function trustedTransport(config: Pick<Environment, "appOrigin" | "bffSharedSecret">): RequestHandler {
  return (request, response, next) => {
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader("Vary", "Cookie");
    const supplied = Buffer.from(request.get("X-BFF-Key") ?? "");
    const expected = Buffer.from(config.bffSharedSecret);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
      throw new ApiError(403, "FORBIDDEN", "Trusted server transport is required.");
    if (request.method !== "GET" && request.method !== "HEAD") {
      if (request.get("Origin") !== config.appOrigin || request.get("X-Prime-Haven-CSRF") !== "1")
        throw new ApiError(403, "CSRF_REJECTED", "Request origin could not be verified.");
      const profileUpload = request.method === "PUT" && request.path === "/me/photo";
      const imageUpload = request.method === "PUT" && /^\/properties\/[0-9a-f-]{36}\/uploads\/[0-9a-f-]{36}\/content$/i.test(request.path);
      if ((imageUpload || profileUpload) && request.get("Content-Encoding") && request.get("Content-Encoding") !== "identity")
        throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Compressed image requests are not supported.");
      const propertyDeletion = request.method === "DELETE" && /^\/(admin|agent)\/properties\/[0-9a-f-]{36}$/i.test(request.path);
      if (!propertyDeletion && (profileUpload ? !request.is("multipart/form-data") : imageUpload ? !["image/jpeg", "image/png", "image/webp"].some(type => request.is(type)) : !request.is("application/json"))) {
        throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", imageUpload ? "Use JPEG, PNG or WebP image bytes." : "Use application/json.");
      }
    }
    next();
  };
}

type AuthenticatedRequest = Request & {
  authenticatedUser?: CurrentUser;
};

export function requireAuthentication(service: AuthService): RequestHandler {
  return async (request: AuthenticatedRequest, _response, next) => {
    request.authenticatedUser = await service.authenticate(bearer(request));
    next();
  };
}

export function currentUser(request: Request): CurrentUser {
  const user = (request as AuthenticatedRequest).authenticatedUser;
  if (!user)
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required.");
  return user;
}

export function requireRoles(...roles: UserRole[]): RequestHandler {
  return (request, _response, next) => {
    if (!roles.includes(currentUser(request).role))
      throw new ApiError(403, "FORBIDDEN", "This role cannot perform the operation.");
    next();
  };
}

function clientAddress(request: Request): string {
  // The BFF supplies the platform-verified address; public forwarding headers are not identities.
  const forwarded = request.get("X-Rate-Limit-Client-IP");
  if (forwarded !== undefined) {
    const address = forwarded.trim();
    if (isIP(address))
      return address.toLowerCase();
    throw new ApiError(503, "RATE_LIMIT_UNAVAILABLE", "This service is temporarily unavailable.");
  }
  if (process.env.VERCEL === "1" || process.env.NODE_ENV === "production")
    throw new ApiError(503, "RATE_LIMIT_UNAVAILABLE", "This service is temporarily unavailable.");
  const address = request.socket.remoteAddress;
  if (address && isIP(address))
    return address.toLowerCase();
  throw new ApiError(503, "RATE_LIMIT_UNAVAILABLE", "This service is temporarily unavailable.");
}

export function loginRateLimit(limit = 30, windowMs = 60_000, db: PrismaClient = prisma, identitySecret = process.env.BFF_SHARED_SECRET): RequestHandler {
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(windowMs) || windowMs < 1 || windowMs > 2_147_483_647)
    throw new Error("Invalid rate limit policy.");
  if (!identitySecret)
    throw new Error("BFF_SHARED_SECRET is required for rate-limit identities.");
  return async (request, response, next) => {
    const route = request.route?.path;
    if (typeof route !== "string" || !route || route.length > 200)
      throw new ApiError(503, "RATE_LIMIT_UNAVAILABLE", "This service is temporarily unavailable.");
    const scope = `${request.method}:${request.baseUrl}${route}`;
    const bucketKey = createHmac("sha256", identitySecret).update(`rate-limit:v1:${scope}:${clientAddress(request)}`).digest("hex");
    let rows: {
      count: bigint;
      retryAfter: number;
    }[];
    try {
      // A single statement increments or resets the bucket atomically across function instances.
      rows = await db.$queryRaw<{
        count: bigint;
        retryAfter: number;
      }[]> `
        WITH "clock" AS MATERIALIZED (
          SELECT clock_timestamp() AS "now"
        ),
        "counter" AS (
          INSERT INTO "RateLimitCounter" ("bucketKey", "count", "expiresAt")
          SELECT ${bucketKey}, 1, "clock"."now" + (${windowMs} * INTERVAL '1 millisecond')
          FROM "clock"
          ON CONFLICT ("bucketKey") DO UPDATE SET
            "count" = CASE
              WHEN "RateLimitCounter"."expiresAt" <= (SELECT "now" FROM "clock") THEN 1
              ELSE "RateLimitCounter"."count" + 1
            END,
            "expiresAt" = CASE
              WHEN "RateLimitCounter"."expiresAt" <= (SELECT "now" FROM "clock") THEN EXCLUDED."expiresAt"
              ELSE "RateLimitCounter"."expiresAt"
            END
          RETURNING "count", "expiresAt"
        ),
        "expired_cleanup" AS (
          DELETE FROM "RateLimitCounter"
          WHERE "bucketKey" IN (
            SELECT "bucketKey"
            FROM "RateLimitCounter"
            WHERE "expiresAt" <= (SELECT "now" FROM "clock")
              AND "bucketKey" <> ${bucketKey}
            ORDER BY "expiresAt"
            LIMIT 100
            FOR UPDATE SKIP LOCKED
          )
          RETURNING "bucketKey"
        )
        SELECT "counter"."count",
          GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("counter"."expiresAt" - clock_timestamp()))))::integer AS "retryAfter"
        FROM "counter"
      `;
    } catch {
      throw new ApiError(503, "RATE_LIMIT_UNAVAILABLE", "This service is temporarily unavailable.");
    }
    const counter = rows[0];
    if (!counter || typeof counter.count !== "bigint" || !Number.isInteger(counter.retryAfter))
      throw new ApiError(503, "RATE_LIMIT_UNAVAILABLE", "This service is temporarily unavailable.");
    if (counter.count > BigInt(limit)) {
      response.setHeader("Retry-After", String(counter.retryAfter));
      throw new ApiError(429, "RATE_LIMITED", "Too many requests.");
    }
    next();
  };
}

export function createRateLimiter(db: PrismaClient, identitySecret: string): RateLimitFactory {
  return (limit = 30, windowMs = 60_000) => loginRateLimit(limit, windowMs, db, identitySecret);
}
