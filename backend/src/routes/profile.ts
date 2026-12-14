import { Router, type RequestHandler } from "express";
import { bearer, currentUser, loginRateLimit, requireAuthentication, requireRoles, type RateLimitFactory } from "../auth/middleware.js";
import type { AuthService } from "../auth/service.js";
import { meEtag, type ProfileService } from "../auth/profile.js";
import { ApiError } from "../http/errors.js";
import { parseId } from "../properties/validation.js";
import { resourceVersionFromRequest, setResourceVersion } from "../http/resource-version.js";

export function profileRouter(auth: AuthService, service: ProfileService, rateLimiter: RateLimitFactory = loginRateLimit) {
  const router = Router();
  const noQuery: RequestHandler = (req, _res, next) => {
    if (req.originalUrl.includes("?")) throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    next();
  };
  const authorized = [noQuery, requireAuthentication(auth), requireRoles("AGENT", "ADMINISTRATOR")];
  router.patch("/me", ...authorized, async (req, res) => {
    const data = await service.update(currentUser(req), bearer(req)!, req.body, resourceVersionFromRequest(req));
    setResourceVersion(res, meEtag(data)); res.json({ data });
  });
  router.post("/me/photo/uploads", ...authorized, rateLimiter(10), async (req, res) => {
    const data = await service.authorizePhoto(currentUser(req), bearer(req)!, req.body, resourceVersionFromRequest(req));
    res.status(201).json({ data });
  });
  router.post("/me/photo/uploads/:assetId/verification", ...authorized, rateLimiter(10), async (req, res) => {
    const data = await service.finalizePhoto(currentUser(req), bearer(req)!, parseId(req.params.assetId), resourceVersionFromRequest(req));
    setResourceVersion(res, meEtag(data)); res.json({ data });
  });
  return router;
}
