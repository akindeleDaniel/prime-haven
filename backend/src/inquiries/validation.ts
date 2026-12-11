import { z } from "zod";
import { email, parseInput } from "../auth/validation.js";
import { ApiError } from "../http/errors.js";

const text = (min: number, max: number) => z.string().trim().min(min).max(max).refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value));

const singleLine = (min: number, max: number) => text(min, max).refine(value => !/[\r\n\t]/.test(value));

export const phone = z.string().max(40).regex(/^[+\d ()-]+$/).transform(value => {
  let digits = value.replace(/[ ()-]/g, "");
  if (/^0[789]\d{9}$/.test(digits))
    digits = "+234" + digits.slice(1);
  else if (/^234[789]\d{9}$/.test(digits))
    digits = "+" + digits;
  else if (digits.startsWith("00"))
    digits = "+" + digits.slice(2);
  return digits;
}).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/));

export const inquirySchema = z.strictObject({
  propertyId: z.string().uuid().nullish(), name: singleLine(1, 120), phone, email, message: text(10, 1000),
  inquiryType: z.enum(["GENERAL", "VIEWING_REQUEST"]), preferredViewingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  preferredViewingTimeSlot: singleLine(1, 80).optional(), consent: z.literal(true), website: z.literal("").optional(),
});

export const statuses = z.enum(["NEW", "CONTACTED", "VIEWING_SCHEDULED", "CLOSED"]);

export const statusSchema = z.strictObject({ status: statuses, viewingAgreed: z.literal(true).optional() });

export const noteSchema = z.strictObject({ body: text(1, 2000) });

export const retrySchema = z.strictObject({ acknowledgePossibleDuplicate: z.literal(true).optional() });

const integer = (max: number) => z.string().regex(/^[1-9]\d*$/).refine(value => Number.isSafeInteger(Number(value)) && Number(value) <= max).transform(Number);

const page = { page: integer(1000000).default(1), pageSize: integer(50).default(20) };

export const pageSchema = z.strictObject(page);

const listSchema = z.strictObject({
  ...page, status: statuses.optional(), propertyId: z.string().uuid().optional(),
  agentId: z.string().uuid().optional(), inquiryType: z.enum(["GENERAL", "VIEWING_REQUEST"]).optional(),
  from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(),
  sort: z.enum(["created_desc", "created_asc"]).default("created_desc"),
}).refine(value => !value.from || !value.to || Date.parse(value.from) < Date.parse(value.to), { path: ["to"] });

export function queryValues(params: URLSearchParams) {
  if (params.toString().length > 8192)
    throw new ApiError(400, "INVALID_REQUEST", "Query is too large.");
  const result: Record<string, string> = Object.create(null);
  for (const [key, value] of params) {
    if (key in result)
      throw new ApiError(400, "INVALID_REQUEST", "Repeated query parameter.");
    result[key] = value;
  }
  return result;
}

export function parseList(params: URLSearchParams, admin: boolean) {
  if (!admin && (params.has("agentId") || params.has("inquiryType")))
    throw new ApiError(400, "INVALID_REQUEST", "Unsupported filter.");
  return parseInput(listSchema, queryValues(params));
}

export function parseSubmission(input: unknown, now: Date) {
  if (input && typeof input === "object" && "website" in input && input.website !== "" && input.website !== undefined)
    throw new ApiError(422, "INVALID_SUBMISSION", "The inquiry could not be submitted.");
  const data = parseInput(inquirySchema, input);
  if (data.inquiryType === "GENERAL" && (data.preferredViewingDate !== undefined || data.preferredViewingTimeSlot !== undefined))
    throw new ApiError(422, "VALIDATION_FAILED", "Viewing preferences apply only to viewing requests.");
  if (data.inquiryType === "VIEWING_REQUEST") {
    const today = new Date(now.getTime() + 3600000).toISOString().slice(0, 10);
    const latest = new Date(Date.parse(today) + 60 * 86400000).toISOString().slice(0, 10);
    const date = data.preferredViewingDate;
    if (!data.propertyId || !date || !data.preferredViewingTimeSlot || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || date <= today || date > latest)
      throw new ApiError(422, "VALIDATION_FAILED", "Choose an eligible property and viewing preference within the next sixty days.");
  }
  return data;
}

export const canonicalMessage = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

export function privacyDue(row: {
  createdAt: Date;
  anonymizedAt: Date | null;
}, now: Date) {
  const date = row.createdAt, year = date.getUTCFullYear() + 2, month = date.getUTCMonth();
  const day = Math.min(date.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  const due = new Date(Date.UTC(year, month, day, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()));
  return !!row.anonymizedAt || now >= due;
}
