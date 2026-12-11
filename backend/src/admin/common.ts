import { createHash } from "node:crypto";
import type { Prisma } from "../generated/prisma/client.js";
import { ApiError } from "../http/errors.js";

export const resourceEtag = (kind: string, value: unknown) => `"${createHash("sha256").update(`${kind}:${JSON.stringify(value)}`).digest("hex")}"`;

export function precondition(etag: string, ifMatch?: string) {
  if (!ifMatch)
    throw new ApiError(428, "PRECONDITION_REQUIRED", "If-Match is required.");
  if (ifMatch !== etag)
    throw new ApiError(412, "STALE_RESOURCE", "Read the latest resource before changing it.");
}

export async function featuredLock(tx: Prisma.TransactionClient) { await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706002::bigint)`; }

export async function lockUsers(tx: Prisma.TransactionClient, ids: string[]) {
  // Administrator first, then Agent subjects in stable order, matching inquiry notification claims.
  for (const id of [ids[0]!, ...[...new Set(ids.slice(1))].filter(id => id !== ids[0]).sort()])
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
}

export const pagination = (page: number, pageSize: number, total: number) => ({ page, pageSize, total, totalPages: Math.ceil(total / pageSize) });
