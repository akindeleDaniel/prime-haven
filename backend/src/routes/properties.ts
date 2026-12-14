import { Router } from "express";
import { bearer, currentUser, requireAuthentication, requireRoles } from "../auth/middleware.js";
import type { AuthService } from "../auth/service.js";
import { emptySchema, parseInput } from "../auth/validation.js";
import type { PropertyService } from "../properties/service.js";
import { ApiError } from "../http/errors.js";
import { resourceVersionFromRequest, setResourceVersion } from "../http/resource-version.js";

export function propertyRouter(auth: AuthService, service: PropertyService): Router {
  const router = Router();
  router.get("/agent/dashboard", requireAuthentication(auth), requireRoles("AGENT"), async (req, res) => {
    if (req.originalUrl.includes("?"))
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    res.json({ data: await service.dashboard(currentUser(req), bearer(req)!) });
  });
  router.get("/properties/:id/preview", requireAuthentication(auth), requireRoles("AGENT", "ADMINISTRATOR"), async (req, res) => {
    if (req.originalUrl.includes("?"))
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.json({ data: await service.preview(currentUser(req), bearer(req)!, req.params.id) });
  });
  router.use("/agent/properties", requireAuthentication(auth), requireRoles("AGENT"));
  router.get("/agent/properties", async (request, response) => {
    response.json(await service.list(currentUser(request), bearer(request)!, new URL(request.originalUrl, "http://localhost").searchParams));
  });
  router.post("/agent/properties", async (request, response) => {
    if (request.originalUrl.includes("?"))
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    const property = await service.create(currentUser(request), bearer(request)!, request.body);
    response.status(201).setHeader("Location", `/api/v1/agent/properties/${property.id}`);
    setResourceVersion(response, property.etag);
    response.json({ data: property });
  });
  router.use("/agent/properties/:id", (request, _response, next) => {
    if (request.originalUrl.includes("?"))
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    next();
  });
  router.get("/agent/properties/:id", async (request, response) => {
    const property = await service.read(currentUser(request), bearer(request)!, request.params.id);
    setResourceVersion(response, property.etag);
    response.json({ data: property });
  });
  router.patch("/agent/properties/:id", async (request, response) => {
    const property = await service.edit(currentUser(request), bearer(request)!, request.params.id, request.body, resourceVersionFromRequest(request));
    setResourceVersion(response, property.etag);
    response.json({ data: property });
  });
  router.post("/agent/properties/:id/duplicates", async (request, response) => {
    parseInput(emptySchema, request.body ?? {});
    const property = await service.duplicate(currentUser(request), bearer(request)!, request.params.id);
    response.status(201).setHeader("Location", `/api/v1/agent/properties/${property.id}`);
    setResourceVersion(response, property.etag);
    response.json({ data: property });
  });
  router.post("/agent/properties/:id/submissions", async (request, response) => {
    const property = await service.submit(currentUser(request), bearer(request)!, request.params.id, request.body, resourceVersionFromRequest(request));
    setResourceVersion(response, property.etag);
    response.json({ data: property });
  });
  router.patch("/agent/properties/:id/status", async (request, response) => {
    const property = await service.changeStatus(currentUser(request), bearer(request)!, request.params.id, request.body, resourceVersionFromRequest(request));
    if ("etag" in property)
      setResourceVersion(response, property.etag);
    response.json({ data: property });
  });
  router.use("/admin/properties", requireAuthentication(auth), requireRoles("ADMINISTRATOR"));
  router.get("/admin/properties", async (request, response) => {
    response.json(await service.adminList(currentUser(request), bearer(request)!, new URL(request.originalUrl, "http://localhost").searchParams));
  });
  router.use("/admin/properties/:id", (request, _response, next) => {
    if (request.originalUrl.includes("?"))
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    next();
  });
  router.get("/admin/properties/:id", async (request, response) => {
    const property = await service.adminRead(currentUser(request), bearer(request)!, request.params.id);
    setResourceVersion(response, property.etag);
    response.json({ data: property });
  });
  router.patch("/admin/properties/:id/status", async (request, response) => {
    const property = await service.changeStatus(currentUser(request), bearer(request)!, request.params.id, request.body, resourceVersionFromRequest(request), true);
    if ("etag" in property)
      setResourceVersion(response, property.etag);
    response.json({ data: property });
  });
  router.patch("/admin/properties/:id/badges", async (req, res) => {
    const data = await service.badges(currentUser(req), bearer(req)!, req.params.id, req.body, resourceVersionFromRequest(req));
    setResourceVersion(res, data.etag);
    res.json({ data });
  });
  router.patch("/admin/properties/:id/owner", async (req, res) => {
    const data = await service.reassign(currentUser(req), bearer(req)!, req.params.id, req.body, resourceVersionFromRequest(req));
    setResourceVersion(res, data.etag);
    res.json({ data });
  });
  for (const scope of ["admin", "agent"])
    router.delete("/" + scope + "/properties/:id", async (req, res) => {
      if ((req.get("Content-Length") ?? "0") !== "0" || req.get("Transfer-Encoding"))
        throw new ApiError(400, "INVALID_REQUEST", "Deletion does not accept a request body.");
      await service.remove(currentUser(req), bearer(req)!, req.params.id, resourceVersionFromRequest(req), scope === "admin");
      res.status(204).end();
    });
  return router;
}
