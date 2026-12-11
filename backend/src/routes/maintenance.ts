import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import type { MaintenanceService } from "../maintenance/service.js";
import { ApiError } from "../http/errors.js";

export function maintenanceRouter(service: MaintenanceService, bffSharedSecret: string) {
  const router = Router();
  router.get("/daily", async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    if (request.originalUrl.includes("?")) throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const secret = process.env.CRON_SECRET;
    if (!secret || secret.length < 32 || !/^[A-Za-z0-9_-]+$/.test(secret) || secret === bffSharedSecret) {
      throw new ApiError(503, "MAINTENANCE_UNAVAILABLE", "Scheduled maintenance is not configured.");
    }
    const expected = Buffer.from(`Bearer ${secret}`);
    const received = Buffer.from(request.get("Authorization") ?? "");
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
      throw new ApiError(401, "UNAUTHENTICATED", "A valid maintenance credential is required.");
    }
    const result = await service.runDaily();
    if (result.state === "completed") console.info(JSON.stringify({ event: "DAILY_MAINTENANCE_COMPLETED", ...result }));
    else if (result.state === "partial") console.error(JSON.stringify({
      event: "DAILY_MAINTENANCE_PARTIAL",
      failures: result.failures,
      budgetExceeded: result.budgetExceeded,
      imageCleanup: result.imageCleanup,
      inquiryRetention: result.inquiryRetention,
      rateLimitCountersDeleted: result.rateLimitCountersDeleted,
    }));
    response.status(result.state === "already_running" ? 202 : result.state === "partial" ? 503 : 200).json({ data: result });
  });
  return router;
}
