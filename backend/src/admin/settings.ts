import type { PrismaClient } from "../generated/prisma/client.js";
import { settingsSchema } from "../public/validation.js";
import { resourceEtag } from "./common.js";

export const fictionalSettings = {
  contactEmail: "hello@primehaven.example", phone: "+2340000000000", whatsappNumber: "+2340000000000",
  address: "12 Concept Avenue, Fictional District, Lagos. Concept project: listings are fictional", socialLinks: [],
  featuredPropertyCount: 6,
};

export function settingsProjection(row: {
  contactEmail: string;
  administratorNotificationEmail: string | null;
  phone: string;
  whatsappNumber: string;
  address: string;
  socialLinks: unknown;
  featuredPropertyCount: number;
  updatedAt: Date;
  updatedById: string | null;
  version: number;
}) {
  const data = settingsSchema.parse({ contactEmail: row.contactEmail, phone: row.phone, whatsappNumber: row.whatsappNumber, address: row.address, socialLinks: row.socialLinks ?? [], featuredPropertyCount: row.featuredPropertyCount });
  return {
    ...data,
    administratorNotificationEmail: row.administratorNotificationEmail,
    updatedAt: row.updatedAt,
    updatedById: row.updatedById,
    etag: resourceEtag("settings", row.version),
  };
}

export type SettingsInitializationSource = "local" | "remote";

// Controlled initialization; never replace existing owner configuration.
export async function initializeFictionalSettings(db: PrismaClient, source: SettingsInitializationSource) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706003::bigint)`;
    const existing = await tx.siteSettings.findUnique({ where: { id: 1 } });
    if (existing)
      return { created: false };
    await tx.siteSettings.create({ data: { id: 1, ...fictionalSettings } });
    await tx.auditLog.create({
      data: {
        action: "SETTINGS_UPDATED",
        subjectType: "SETTINGS",
        subjectReference: "site-settings",
        summary: `Fictional website settings initialized ${source === "local" ? "locally" : "remotely"}.`,
      },
    });
    return { created: true };
  });
}
