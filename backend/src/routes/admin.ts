import { Router } from "express";
import { bearer, currentUser, requireAuthentication, requireRoles } from "../auth/middleware.js";
import type { AuthService } from "../auth/service.js";
import type { AdministrationService } from "../admin/service.js";
import { ApiError } from "../http/errors.js";
import { resourceVersionFromRequest, setResourceVersion } from "../http/resource-version.js";

export function administrationRouter(auth: AuthService, service: AdministrationService): Router {
  const router = Router();
  router.use(["/admin/agents", "/admin/settings", "/admin/amenities", "/admin/audit-logs"], requireAuthentication(auth), requireRoles("ADMINISTRATOR"));
  const query = (url: string) => new URL(url, "http://localhost").searchParams;
  router.get("/admin/agents", async (req, res) => { res.json(await service.agents(currentUser(req), bearer(req)!, query(req.originalUrl))); });
  router.get("/admin/agents/:id", async (req, res) => {
    if (query(req.originalUrl).size)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const data = await service.agent(currentUser(req), bearer(req)!, req.params.id);
    setResourceVersion(res, data.etag);
    res.json({ data });
  });
  router.patch("/admin/agents/:id/account-status", async (req, res) => {
    if (query(req.originalUrl).size)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const data = await service.accountStatus(currentUser(req), bearer(req)!, req.params.id, req.body, resourceVersionFromRequest(req));
    setResourceVersion(res, data.etag);
    res.json({ data });
  });
  router.patch("/admin/agents/:id/private-drafts/reassign", async (req, res) => {
    if (query(req.originalUrl).size)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const data = await service.recoverPrivateDrafts(currentUser(req), bearer(req)!, req.params.id, req.body, resourceVersionFromRequest(req));
    setResourceVersion(res, data.etag);
    res.json({ data });
  });
  router.use("/admin/settings", (req, _res, next) => {
    if (query(req.originalUrl).size)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported."); next();
  });
  router.get("/admin/settings", async (req, res) => { const data = await service.settings(currentUser(req), bearer(req)!); setResourceVersion(res, data.etag); res.json({ data }); });
  router.patch("/admin/settings", async (req, res) => { const data = await service.updateSettings(currentUser(req), bearer(req)!, req.body, resourceVersionFromRequest(req)); setResourceVersion(res, data.etag); res.json({ data }); });
  router.get("/admin/amenities", async (req, res) => { res.json(await service.amenities(currentUser(req), bearer(req)!, query(req.originalUrl))); });
  router.post("/admin/amenities", async (req, res) => {
    if (query(req.originalUrl).size)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const data = await service.createAmenity(currentUser(req), bearer(req)!, req.body);
    setResourceVersion(res.status(201), data.etag);
    res.json({ data });
  });
  router.patch("/admin/amenities/:id", async (req, res) => {
    if (query(req.originalUrl).size)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const data = await service.updateAmenity(currentUser(req), bearer(req)!, req.params.id, req.body, resourceVersionFromRequest(req));
    setResourceVersion(res, data.etag);
    res.json({ data });
  });
  router.get("/admin/amenities/:id/deletion-preview", async (req, res) => {
    if (query(req.originalUrl).size)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const data = await service.amenityDeletionPreview(currentUser(req), bearer(req)!, req.params.id);
    setResourceVersion(res, data.etag);
    res.json({ data });
  });
  router.delete("/admin/amenities/:id", async (req, res) => {
    if (query(req.originalUrl).size)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const data = await service.deleteAmenity(currentUser(req), bearer(req)!, req.params.id, req.body, resourceVersionFromRequest(req));
    res.json({ data });
  });
  router.get("/admin/audit-logs", async (req, res) => { res.json(await service.auditLogs(currentUser(req), bearer(req)!, query(req.originalUrl))); });
  return router;
}
