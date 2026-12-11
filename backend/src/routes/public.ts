import { Router } from "express";
import { loginRateLimit, type RateLimitFactory } from "../auth/middleware.js";
import { emptySchema, parseInput } from "../auth/validation.js";
import { ApiError } from "../http/errors.js";
import type { PublicDiscoveryService } from "../public/service.js";

export function publicRouter(service: PublicDiscoveryService, rateLimiter: RateLimitFactory = loginRateLimit): Router {
  const router = Router();
  router.get("/public/properties", async (request, response) => {
    response.json(await service.search(new URL(request.originalUrl, "http://localhost").searchParams));
  });
  router.get("/public/amenities", async (request, response) => {
    response.json(await service.amenities(new URL(request.originalUrl, "http://localhost").searchParams));
  });
  router.get("/public/sitemap", async (request, response) => {
    response.json(await service.sitemap(new URL(request.originalUrl, "http://localhost").searchParams));
  });
  const noQuery = (url: string) => {
    if (url.includes("?"))
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
  };
  router.get("/public/settings", async (request, response) => {
    noQuery(request.originalUrl);
    response.json({ data: await service.settings() });
  });
  router.get("/public/properties/:slug", async (request, response) => {
    noQuery(request.originalUrl);
    const data = await service.detail(request.params.slug);
    if ("availability" in data)
      response.setHeader("X-Robots-Tag", "noindex, nofollow");
    response.json({ data });
  });
  router.get("/public/properties/:slug/similar", async (request, response) => {
    noQuery(request.originalUrl);
    response.json({ data: await service.similar(request.params.slug) });
  });
  router.post("/public/properties/:slug/views", rateLimiter(120), async (request, response) => {
    noQuery(request.originalUrl);
    parseInput(emptySchema, request.body ?? {});
    response.json({ data: await service.incrementViews(request.params.slug) });
  });
  return router;
}
