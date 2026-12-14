import { Router } from "express";
import { bearer, currentUser, requireAuthentication, requireRoles, loginRateLimit, type RateLimitFactory } from "../auth/middleware.js";
import type { AuthService } from "../auth/service.js";
import type { ImageService } from "../images/service.js";
import { emptySchema, parseInput } from "../auth/validation.js";
import { ApiError } from "../http/errors.js";
import { resourceVersionFromRequest, setResourceVersion } from "../http/resource-version.js";
export function imageRouter(auth: AuthService, images: ImageService, rateLimiter: RateLimitFactory = loginRateLimit) {
  const router = Router();
  router.use("/properties", requireAuthentication(auth), requireRoles("AGENT"), (request, _response, next) => {
    if (request.originalUrl.includes("?")) throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    next();
  });
  router.post("/properties/:id/uploads", rateLimiter(30), async (request, response) => {
    const data = await images.authorize(currentUser(request), bearer(request)!, request.params.id, request.body);
    response.status(201).setHeader("Location", data.uploadUrl);
    response.json({ data });
  });
  router.post("/properties/:id/uploads/:assetId/verification", rateLimiter(30), async (request, response) => {
    parseInput(emptySchema, request.body);
    response.json({ data: await images.verify(currentUser(request), bearer(request)!, request.params.id, request.params.assetId) });
  });
  router.put("/properties/:id/images", async (request, response) => {
    const data = await images.gallery(currentUser(request), bearer(request)!, request.params.id, request.body, resourceVersionFromRequest(request));
    setResourceVersion(response, data.etag);
    response.json({ data });
  });
  return router;
}
