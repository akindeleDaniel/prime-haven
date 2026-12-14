import { Router } from "express";
import { bearer, currentUser, loginRateLimit, requireAuthentication, requireRoles, type RateLimitFactory } from "../auth/middleware.js";
import type { AuthService } from "../auth/service.js";
import type { InquiryService } from "../inquiries/service.js";
import { ApiError } from "../http/errors.js";
import { resourceVersionFromRequest, setResourceVersion } from "../http/resource-version.js";

export function inquiryRouter(auth: AuthService, service: InquiryService, rateLimiter: RateLimitFactory = loginRateLimit) {
  const router = Router();
  const noQuery = (url: string) => {
    if (url.includes("?"))
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
  };
  const params = (url: string) => new URL(url, "http://localhost").searchParams;
  router.post("/public/inquiries", rateLimiter(30), async (request, response) => {
    noQuery(request.originalUrl);
    response.status(201).json({ data: await service.submit(request.body) });
  });
  router.use("/agent/inquiries", requireAuthentication(auth), requireRoles("AGENT"));
  router.get("/agent/inquiries", async (request, response) => { response.json(await service.list(currentUser(request), bearer(request)!, params(request.originalUrl))); });
  router.use("/admin/inquiries", requireAuthentication(auth), requireRoles("ADMINISTRATOR"));
  router.get("/admin/inquiries", async (request, response) => { response.json(await service.list(currentUser(request), bearer(request)!, params(request.originalUrl), true)); });
  router.delete("/admin/inquiries/:id", async (request, response) => {
    noQuery(request.originalUrl);
    await service.privacy.deleteVerified(currentUser(request), bearer(request)!, request.params.id, request.body, resourceVersionFromRequest(request));
    response.status(204).end();
  });
  router.get("/admin/inquiries/:id/notifications", async (request, response) => {
    noQuery(request.originalUrl);
    response.json({ data: await service.notifications.list(currentUser(request), bearer(request)!, request.params.id) });
  });
  router.post("/admin/inquiries/:id/notifications/:notificationId/retries", async (request, response) => {
    noQuery(request.originalUrl);
    response.status(202).json({ data: await service.notifications.retry(currentUser(request), bearer(request)!, request.params.id, request.params.notificationId, request.body) });
  });
  router.use("/inquiries", requireAuthentication(auth), requireRoles("AGENT", "ADMINISTRATOR"));
  router.get("/inquiries/:id", async (request, response) => {
    noQuery(request.originalUrl);
    const data = await service.read(currentUser(request), bearer(request)!, request.params.id);
    setResourceVersion(response, data.etag);
    response.json({ data });
  });
  router.patch("/inquiries/:id/status", async (request, response) => {
    noQuery(request.originalUrl);
    const data = await service.status(currentUser(request), bearer(request)!, request.params.id, request.body, resourceVersionFromRequest(request));
    setResourceVersion(response, data.etag);
    response.json({ data });
  });
  router.get("/inquiries/:id/notes", async (request, response) => { response.json(await service.notes(currentUser(request), bearer(request)!, request.params.id, params(request.originalUrl))); });
  router.post("/inquiries/:id/notes", async (request, response) => {
    noQuery(request.originalUrl);
    const data = await service.addNote(currentUser(request), bearer(request)!, request.params.id, request.body);
    response.status(201).json({ data });
  });
  return router;
}
