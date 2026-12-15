export function isFictionalEmail(value: string): boolean {
  const domain = value.trim().toLowerCase().split("@").at(-1) ?? "";
  return /(?:^|\.)(?:example|test|invalid|localhost)$/.test(domain)
    || /^(?:example\.com|example\.net|example\.org)$/.test(domain);
}

export function emailHref(value: string): string | null {
  const email = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !isFictionalEmail(email)
    ? `mailto:${email}` : null;
}

export function contactPhoneNumber(value: string | null | undefined): string | null {
  const digits = value?.replace(/\D/g, "") ?? "";
  const international = digits.startsWith("0") ? `234${digits.slice(1)}` : digits;
  if (!/^[1-9]\d{7,14}$/.test(international) || /^2340+$/.test(international))
    return null;
  return international;
}

export function phoneHref(value: string): string | null {
  return contactPhoneNumber(value) ? `tel:${value.replace(/[^+\d]/g, "")}` : null;
}
