import { Router, raw, type RequestHandler } from "express";
import { bearer, currentUser, loginRateLimit, requireAuthentication, requireRoles } from "../auth/middleware.js";
import type { AuthService } from "../auth/service.js";
import { meEtag, type ProfileService } from "../auth/profile.js";
import { ApiError } from "../http/errors.js";
import { MAX_IMAGE_BYTES } from "../images/validation.js";

export function profileRouter(auth: AuthService, service: ProfileService) {
  const router = Router();
  const noQuery: RequestHandler = (req, _res, next) => {
    if (req.originalUrl.includes("?")) throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    next();
  };
  const authorized = [noQuery, requireAuthentication(auth), requireRoles("AGENT", "ADMINISTRATOR")];
  router.patch("/me", ...authorized, async (req, res) => {
    const data = await service.update(currentUser(req), bearer(req)!, req.body, req.get("If-Match"));
    res.setHeader("ETag", meEtag(data)); res.json({ data });
  });
  router.put("/me/photo", ...authorized, loginRateLimit(10), raw({ type: "multipart/form-data", limit: MAX_IMAGE_BYTES + 16384, inflate: false }), async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send a multipart file.");
    let form: FormData;
    try { form = await new Response(new Uint8Array(req.body), { headers: { "Content-Type": req.get("Content-Type")! } }).formData(); }
    catch { throw new ApiError(400, "INVALID_REQUEST", "Invalid multipart form."); }
    const values = [...form.entries()], file = form.get("file");
    if (values.length !== 1 || values[0]![0] !== "file" || !(file instanceof File)) throw new ApiError(400, "INVALID_REQUEST", "Send exactly one file field.");
    if (file.size > MAX_IMAGE_BYTES) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Profile image exceeds 5,000,000 bytes.");
    const data = await service.photo(currentUser(req), bearer(req)!, Buffer.from(await file.arrayBuffer()), req.get("If-Match"), String(res.locals.requestId));
    res.setHeader("ETag", meEtag(data)); res.json({ data });
  });
  return router;
}
