import { z } from "zod";
import { parseInput } from "../auth/validation.js";
import { ApiError } from "../http/errors.js";
import { contentSchema, states } from "../properties/validation.js";

const integer = (maximum: number) => z.string().regex(/^[1-9]\d*$/).refine(value => Number.isSafeInteger(Number(value)) && Number(value) <= maximum).transform(Number);

const count = z.string().regex(/^(0|[1-9]\d?)$/).refine(value => Number(value) <= 20).transform(Number);

const price = z.string().regex(/^[1-9]\d{0,18}$/).refine(value => /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n);

const text = z.string().trim().min(1).max(120).refine(value => !/[\u0000-\u001f\u007f]/.test(value));

export const pageSchema = z.strictObject({ page: integer(1000000).default(1), pageSize: integer(50).default(20) });

const searchSchema = z.strictObject({
  page: integer(1000000).default(1), pageSize: z.literal("12").optional(),
  purpose: contentSchema.shape.purpose.unwrap().unwrap().optional(),
  propertyType: contentSchema.shape.propertyType.unwrap().unwrap().optional(), state: z.enum(states).optional(),
  location: text.optional(), q: text.optional(), minPriceNaira: price.optional(), maxPriceNaira: price.optional(),
  minBedrooms: count.optional(), minBathrooms: count.optional(),
  verifiedOnly: z.enum(["true", "false"]).optional(), featuredOnly: z.enum(["true", "false"]).optional(),
  amenityId: z.array(z.string().uuid()).max(200).optional(), id: z.array(z.string().uuid()).max(50).optional(),
  sort: z.enum(["newest", "price_asc", "price_desc"]).default("newest"),
}).refine(query => !query.minPriceNaira || !query.maxPriceNaira || BigInt(query.minPriceNaira) <= BigInt(query.maxPriceNaira), { path: ["maxPriceNaira"] });

function values(params: URLSearchParams, repeated: string[] = []) {
  if (params.toString().length > 8192)
    throw new ApiError(400, "INVALID_REQUEST", "Query is too large.");
  const result: Record<string, string | string[]> = Object.create(null);
  for (const key of new Set(params.keys())) {
    const entries = params.getAll(key);
    if (!repeated.includes(key) && entries.length > 1)
      throw new ApiError(400, "INVALID_REQUEST", "Repeated query parameter.");
    result[key] = repeated.includes(key) ? [...new Set(entries)] : entries[0];
  }
  return result;
}

export const parseSearch = (params: URLSearchParams) => parseInput(searchSchema, values(params, ["amenityId", "id"]));

export const parsePage = (params: URLSearchParams) => parseInput(pageSchema, values(params));

export function parseSlug(input: unknown) {
  const result = z.string().max(150).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).safeParse(input);
  if (!result.success)
    throw new ApiError(404, "NOT_FOUND", "Property not found.");
  return result.data;
}

export const settingsSchema = z.strictObject({
  featuredPropertyCount: z.number().int().min(0).max(6),
  contactEmail: z.string().max(254).email(), phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
  whatsappNumber: z.string().regex(/^\+[1-9]\d{7,14}$/), address: z.string().trim().min(1).max(300),
  socialLinks: z.array(z.strictObject({
    label: z.string().trim().min(1).max(40), url: z.string().max(2048).url().refine(value => {
      try {
        const url = new URL(value);
        return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
      } catch {
        return false;
      }
    })
  })).max(10).refine(items => new Set(items.map(item => item.label.toLowerCase())).size === items.length),
});
