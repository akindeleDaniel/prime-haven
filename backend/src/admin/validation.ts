import { z } from "zod";
import { AuditAction, AuditSubjectType } from "../generated/prisma/client.js";
import { parseInput } from "../auth/validation.js";
import { settingsSchema } from "../public/validation.js";
import { administratorNotificationEmailSchema } from "./notification-email.js";
import { pageSchema, queryValues } from "../inquiries/validation.js";
import { amenityIconKeys } from "./amenity-icons.js";

export const nonEmptyPatch = (value: object) => Object.keys(value).length > 0;

const text = (min: number, max: number) => z.string().trim().min(min).max(max).refine(value => !/[\u0000-\u001f\u007f]/.test(value));

export const accountSchema = z.strictObject({
  accountStatus: z.enum(["ACTIVE", "DEACTIVATED"]),
  mode: z.enum(["NORMAL", "EMERGENCY"]).optional(),
  reason: text(1, 1000).optional(),
  privateDraftDisposition: z.enum(["PRESERVE", "REASSIGN"]).optional(),
  privateDraftsEtag: z.string().regex(/^"[0-9a-f]{64}"$/).optional(),
  privateDraftTargetAgentId: z.string().uuid().optional(),
}).superRefine((data, ctx) => {
  if (data.accountStatus === "DEACTIVATED" && !data.mode)
    ctx.addIssue({ code: "custom", path: ["mode"], message: "Select normal or emergency deactivation." });
  if (data.accountStatus === "DEACTIVATED" && data.mode === "EMERGENCY" && !data.reason)
    ctx.addIssue({ code: "custom", path: ["reason"], message: "Emergency reason is required." });
  if (data.accountStatus === "ACTIVE" && (data.mode || data.reason || data.privateDraftDisposition || data.privateDraftsEtag || data.privateDraftTargetAgentId))
    ctx.addIssue({ code: "custom", path: ["mode"], message: "Reactivation does not accept deactivation fields." });
  if (data.privateDraftDisposition === "REASSIGN" && !data.privateDraftTargetAgentId)
    ctx.addIssue({ code: "custom", path: ["privateDraftTargetAgentId"], message: "Select an active recipient agent." });
  if (data.privateDraftDisposition !== "REASSIGN" && data.privateDraftTargetAgentId)
    ctx.addIssue({ code: "custom", path: ["privateDraftTargetAgentId"], message: "A recipient applies only to reassignment." });
});

export const privateDraftRecovery = z.strictObject({
  targetAgentId: z.string().uuid(),
  privateDraftsEtag: z.string().regex(/^"[0-9a-f]{64}"$/),
});

export const ownerSchema = z.strictObject({ ownerId: z.string().uuid() });

export const badgeSchema = z.strictObject({ verified: z.boolean().optional(), featured: z.boolean().optional() }).refine(nonEmptyPatch);

export const settingsPatch = settingsSchema.partial().extend({
  administratorNotificationEmail: administratorNotificationEmailSchema.optional(),
}).refine(nonEmptyPatch);

export const amenityCreate = z.strictObject({ name: text(1, 120), iconKey: z.enum(amenityIconKeys).nullable().optional() });

export const amenityPatch = amenityCreate.partial().extend({ isActive: z.boolean().optional() }).refine(nonEmptyPatch);

export const amenityDeletion = z.strictObject({
  propertyCount: z.number().int().nonnegative(),
  publishedCount: z.number().int().nonnegative(),
});

const agentQuery = pageSchema.extend({ accountStatus: z.enum(["ACTIVE", "DEACTIVATED"]).optional(), activated: z.enum(["true", "false"]).optional(), sort: z.enum(["created_desc", "name_asc"]).default("created_desc") });

const amenityQuery = pageSchema.extend({ isActive: z.enum(["true", "false"]).optional() });

const auditQuery = pageSchema.extend({
  actorId: z.string().uuid().optional(), action: z.enum(AuditAction).optional(), subjectType: z.enum(AuditSubjectType).optional(),
  subjectReference: text(1, 120).optional(), from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(), sort: z.enum(["created_desc", "created_asc"]).default("created_desc")
}).refine(value => !value.from || !value.to || Date.parse(value.from) < Date.parse(value.to), { path: ["to"] });

export const parseAgentQuery = (params: URLSearchParams) => parseInput(agentQuery, queryValues(params));

export const parseAmenityQuery = (params: URLSearchParams) => parseInput(amenityQuery, queryValues(params));

export const parseAuditQuery = (params: URLSearchParams) => parseInput(auditQuery, queryValues(params));
