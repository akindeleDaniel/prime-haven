import type { Request, Response } from "express";
import { ApiError } from "./errors.js";

export function resourceVersionFromRequest(request: Request): string | undefined {
  // Both transports must carry the same strong token when a direct client supplies both.
  const applicationVersion = request.get("X-Resource-Version");
  const legacyIfMatch = request.get("If-Match");

  if (applicationVersion !== undefined && legacyIfMatch !== undefined && applicationVersion !== legacyIfMatch)
    throw new ApiError(400, "INVALID_REQUEST", "Conflicting resource version headers.");

  return applicationVersion ?? legacyIfMatch;
}

export function setResourceVersion(response: Response, version: string): void {
  response.setHeader("ETag", version);
  response.setHeader("X-Resource-Version", version);
}
