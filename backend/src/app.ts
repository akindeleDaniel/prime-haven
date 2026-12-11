import { ProfileService } from "./auth/profile.js";
import { profileRouter } from "./routes/profile.js";
import { AdministrationService } from "./admin/service.js";
import { administrationRouter } from "./routes/admin.js";
import express, { type Express } from "express";
import { healthRouter } from "./routes/health.js";
import { getEnvironment, type Environment } from "./config/environment.js";
import { prisma } from "./db/prisma.js";
import { AuthService } from "./auth/service.js";
import { createRateLimiter, trustedTransport } from "./auth/middleware.js";
import { authRouter } from "./routes/auth.js";
import { ApiError, errorHandler, requestContext } from "./http/errors.js";
import { PropertyService } from "./properties/service.js";
import { propertyRouter } from "./routes/properties.js";
import { ImageService } from "./images/service.js";
import { CloudinaryHttpProvider } from "./images/cloudinary.js";
import { imageRouter } from "./routes/images.js";
import { publicRouter } from "./routes/public.js";
import { PublicDiscoveryService } from "./public/service.js";
import { InquiryService } from "./inquiries/service.js";
import { inquiryRouter } from "./routes/inquiries.js";
import { MaintenanceService } from "./maintenance/service.js";
import { maintenanceRouter } from "./routes/maintenance.js";

export function createApp(config: Pick<Environment, "appOrigin" | "bffSharedSecret"> = getEnvironment(), service = new AuthService(prisma), properties = new PropertyService(prisma),
  images = new ImageService(prisma, new CloudinaryHttpProvider(), config.bffSharedSecret), discovery = new PublicDiscoveryService(prisma),
  inquiries = new InquiryService(prisma, config.bffSharedSecret), administration = new AdministrationService(prisma), profiles = new ProfileService(prisma, new CloudinaryHttpProvider()),
  rateLimiter = createRateLimiter(prisma, config.bffSharedSecret), maintenance = new MaintenanceService(prisma, images, inquiries.privacy)): Express {
  const app = express();

  app.disable("x-powered-by");
  app.disable("etag");
  app.set("trust proxy", false);
  app.use(requestContext);
  app.use("/health", healthRouter);
  app.use("/maintenance", maintenanceRouter(maintenance, config.bffSharedSecret));
  const authJson = express.json({ limit: "8kb", strict: true });
  const propertyJson = express.json({ limit: "32kb", strict: true });
  app.use("/api/v1", trustedTransport(config), (request, response, next) => {
    const parse = request.path === "/agent/properties" || request.path.startsWith("/agent/properties/") || request.path === "/admin/properties" || request.path.startsWith("/admin/properties/") || request.path.startsWith("/properties/") || request.path === "/admin/settings" ? propertyJson : authJson;
    parse(request, response, next);
  }, inquiryRouter(service, inquiries, rateLimiter), publicRouter(discovery, rateLimiter), imageRouter(service, images, rateLimiter),
  propertyRouter(service, properties), administrationRouter(service, administration), profileRouter(service, profiles, rateLimiter), authRouter(service, rateLimiter));
  app.use((_request, _response) => { throw new ApiError(404, "NOT_FOUND", "Resource not found."); });
  app.use(errorHandler);

  return app;
}
