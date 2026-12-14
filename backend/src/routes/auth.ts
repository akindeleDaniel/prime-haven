import { meEtag } from "../auth/profile.js";
import { Router } from "express";
import { ApiError } from "../http/errors.js";
import { resourceVersionFromRequest, setResourceVersion } from "../http/resource-version.js";
import { bearer, currentUser, loginRateLimit, requireAuthentication, requireRoles, type RateLimitFactory } from "../auth/middleware.js";
import type { AuthService } from "../auth/service.js";
import { agentCreateSchema, emptySchema, loginSchema, otpCodeSchema, otpSettingSchema, parseInput } from "../auth/validation.js";

export function authRouter(service: AuthService, rateLimiter: RateLimitFactory = loginRateLimit): Router {
  const router = Router();
  router.use((request, _response, next) => {
    if (request.path.startsWith("/agent/properties"))
      return next("router");
    if (Object.keys(request.query).length)
      throw new ApiError(400, "INVALID_REQUEST", "Query parameters are not supported.");
    next();
  });
  router.post("/auth/password-reset-requests", rateLimiter(30), async (request, response) => {
    await service.requestPasswordReset(request.body);
    response.status(202).json({ data: { message: "If eligible, password reset instructions will be sent." } });
  });
  router.post("/auth/password-resets", rateLimiter(30), async (request, response) => {
    await service.resetPassword(request.body);
    response.status(204).end();
  });
  router.put("/me/password", rateLimiter(30), requireAuthentication(service), requireRoles("AGENT", "ADMINISTRATOR"), async (request, response) => {
    await service.changePassword(bearer(request), request.body);
    response.status(204).end();
  });
  router.post("/auth/sign-in", rateLimiter(), async (request, response) => {
    const input = parseInput(loginSchema, request.body);
    const session = await service.login(input.email, input.password, bearer(request));
    if (session.challenge === true) {
      response.setHeader("X-OTP-Challenge", session.challengeToken);
      response.status(202).json({ data: { verificationRequired: true, expiresAt: session.expiresAt, resendAfter: session.resendAfter } });
      return;
    }
    // Internal only: Next validates these, owns Set-Cookie and strips the headers.
    response.setHeader("X-Session-Token", session.token);
    response.setHeader("X-Session-Expires", session.absoluteExpiresAt.toISOString());
    response.json({ data: session.user });
  });
  router.post("/auth/otp-verifications", rateLimiter(30), async (request, response) => {
    const { code } = parseInput(otpCodeSchema, request.body);
    const result = await service.verifyOtp(request.get("X-OTP-Challenge") ?? undefined, code, bearer(request));
    if ("setting" in result) {
      response.status(204).end();
      return;
    }
    response.setHeader("X-Session-Token", result.token);
    response.setHeader("X-Session-Expires", result.absoluteExpiresAt.toISOString());
    response.json({ data: result.user });
  });
  router.post("/auth/otp-resends", rateLimiter(15), async (request, response) => {
    parseInput(emptySchema, request.body);
    response.json({ data: await service.resendOtp(request.get("X-OTP-Challenge") ?? undefined) });
  });
  router.get("/me/security", requireAuthentication(service), requireRoles("AGENT", "ADMINISTRATOR"), async (request, response) => {
    response.json({ data: await service.securitySettings(bearer(request)) });
  });
  router.post("/me/security/otp-requests", rateLimiter(15), requireAuthentication(service), requireRoles("AGENT"), async (request, response) => {
    const data = parseInput(otpSettingSchema, request.body);
    const challenge = await service.requestOtpSetting(bearer(request), data.enabled, data.currentPassword);
    response.setHeader("X-OTP-Challenge", challenge.challengeToken);
    response.status(202).json({ data: { verificationRequired: true, expiresAt: challenge.expiresAt, resendAfter: challenge.resendAfter } });
  });
  router.post("/auth/sign-out", async (request, response) => {
    parseInput(emptySchema, request.body ?? {});
    await service.logout(bearer(request));
    response.status(204).end();
  });
  router.get("/me", requireAuthentication(service), requireRoles("AGENT", "ADMINISTRATOR"), (request, response) => {
    const user = currentUser(request);
    setResourceVersion(response, meEtag(user));
    response.json({ data: user });
  });
  router.post("/auth/invitation-acceptances", rateLimiter(), async (request, response) => {
    await service.acceptInvitation(request.body);
    response.status(204).end();
  });
  router.post("/admin/agents", requireAuthentication(service), requireRoles("ADMINISTRATOR"), async (request, response) => {
    const input = parseInput(agentCreateSchema, request.body);
    const result = await service.createAgent(currentUser(request).id, input, bearer(request)!);
    setResourceVersion(response, result.agent.etag);
    response.status(201).json({ data: result });
  });
  router.post("/admin/agents/:id/invitations", requireAuthentication(service), requireRoles("ADMINISTRATOR"), async (request, response) => {
    parseInput(emptySchema, request.body ?? {});
    response.status(202).json({ data: await service.resendAgentInvitation(currentUser(request).id, request.params.id, resourceVersionFromRequest(request), bearer(request)!) });
  });
  return router;
}
