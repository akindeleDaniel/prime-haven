const DEFAULT_PORT = 3001;

export interface Environment {
  port: number;
  appOrigin: string;
  bffSharedSecret: string;
}

export function emailDeliveryEnabled(): boolean {
  const value = process.env.EMAIL_ENABLED;
  if (value === "true")
    return true;
  if (value === undefined || value === "false")
    return false;
  throw new Error("EMAIL_ENABLED must be true or false.");
}

export function otpAdminEnforced(): boolean {
  if (process.env.OTP_ADMIN_ENFORCED === undefined || process.env.OTP_ADMIN_ENFORCED === "false")
    return false;
  if (process.env.OTP_ADMIN_ENFORCED === "true")
    return true;
  throw new Error("OTP_ADMIN_ENFORCED must be true or false.");
}

export function otpSecret(): string {
  const secret = process.env.OTP_HMAC_SECRET;
  if (!secret || !/^[\x21-\x7e]{43,256}$/.test(secret))
    throw new Error("OTP_HMAC_SECRET must be a dedicated secret of at least 43 printable characters.");
  return secret;
}

export function getEnvironment(): Environment {
  const emailEnabled = emailDeliveryEnabled();
  if (otpAdminEnforced()) {
    if (!emailEnabled || !process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL || process.env.OTP_EMAIL_READY !== "true")
      throw new Error("Administrator OTP enforcement requires enabled, operator-verified Resend delivery (OTP_EMAIL_READY=true).");
    if (otpSecret() === process.env.BFF_SHARED_SECRET)
      throw new Error("OTP_HMAC_SECRET must differ from BFF_SHARED_SECRET.");
  }
  if (process.env.NODE_ENV === "production" && emailEnabled &&
    (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL)) {
    throw new Error("Enabled email requires Resend credentials in production.");
  }
  const portValue = process.env.PORT;
  const port = portValue ? Number(portValue) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535.");
  }
  const origin = new URL(process.env.APP_ORIGIN ?? "http://localhost:3000");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (origin.href !== `${origin.origin}/` || origin.username || origin.password ||
    (origin.protocol !== "https:" && !(process.env.AUTH_ALLOW_LOCAL_HTTP === "true" && local && origin.protocol === "http:"))) {
    throw new Error("APP_ORIGIN must be an exact HTTPS origin (HTTP loopback is development-only).");
  }
  const bffSharedSecret = process.env.BFF_SHARED_SECRET;
  if (!bffSharedSecret || !/^[\x21-\x7e]{32,256}$/.test(bffSharedSecret))
    throw new Error("BFF_SHARED_SECRET must have 32-256 printable ASCII bytes without spaces.");
  return { port, appOrigin: origin.origin, bffSharedSecret };
}
