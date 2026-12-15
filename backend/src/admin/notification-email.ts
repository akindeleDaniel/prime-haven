import { z } from "zod";

const fictionalDomain = /(?:^|\.)(?:example|test|invalid|localhost)$/i;
const reservedExampleDomain = /^(?:example\.com|example\.net|example\.org)$/i;

export const administratorNotificationEmailSchema = z.preprocess(
  value => value === "" ? null : value,
  z.string().trim().toLowerCase().max(254).email().refine(value => {
    const domain = value.slice(value.lastIndexOf("@") + 1);
    return !fictionalDomain.test(domain) && !reservedExampleDomain.test(domain);
  }, "Use an operational email address, not a fictional placeholder domain.").nullable(),
);

export function administratorRecipient(value: unknown): string | null {
  const result = administratorNotificationEmailSchema.safeParse(value);
  return result.success ? result.data : null;
}
