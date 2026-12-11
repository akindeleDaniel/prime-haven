import { z } from "zod";
import { ApiError } from "../http/errors.js";

const password = z.string().refine(value => Buffer.byteLength(value, "utf8") <= 72 && !value.includes("\0"), "This password is too long or contains an unsupported character. Try a shorter password without unusual control characters.");

export const newPassword = password.refine(value => Array.from(value).length >= 10, "Password must have at least 10 characters.");

export const email = z.string().trim().toLowerCase().max(254).email();

export const loginSchema = z.strictObject({ email, password: password.min(1) });

export const otpCodeSchema = z.strictObject({ code: z.string().regex(/^\d{6}$/) });

export const otpSettingSchema = z.strictObject({ enabled: z.boolean(), currentPassword: password.min(1) });

export const emptySchema = z.strictObject({});

export const bootstrapSchema = z.strictObject({
  name: z.string().trim().min(1).max(120), email,
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/), password: newPassword,
});

export const agentCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(120).refine(value => !/[\u0000-\u001f\u007f]/.test(value), "Name contains unsupported control characters."), email,
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
});

export const invitationAcceptanceSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password: newPassword,
});

export const agentIdSchema = z.string().uuid();

export const passwordResetRequestSchema = z.strictObject({ email });

export const passwordResetSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), newPassword,
});

export const passwordChangeSchema = z.strictObject({ currentPassword: password.min(1), newPassword });

export function rejectUnsafeKeys(value: unknown): void {
  if (!value || typeof value !== "object")
    return;
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith("$") || key.includes("."))
      throw new ApiError(400, "INVALID_REQUEST", "Unexpected request field.");
    rejectUnsafeKeys(child);
  }
}

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  rejectUnsafeKeys(input);
  const result = schema.safeParse(input);
  if (!result.success) {
    const unexpected = result.error.issues.some(issue => issue.code === "unrecognized_keys");
    throw new ApiError(unexpected ? 400 : 422, unexpected ? "INVALID_REQUEST" : "VALIDATION_FAILED", "Check the request fields.", result.error.issues.map(issue => ({ path: issue.path.map(String).join("."), code: issue.code.toUpperCase(), message: issue.code === "unrecognized_keys" ? "Unexpected field." : "Invalid value." })));
  }
  return result.data;
}
