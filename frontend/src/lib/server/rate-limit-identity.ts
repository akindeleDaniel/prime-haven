import "server-only";
import { isIP } from "node:net";

export function addTrustedRateLimitClientIp(request: Request, headers: Headers): void {
  if (process.env.VERCEL !== "1") return;
  const address = request.headers.get("x-vercel-forwarded-for")?.trim();
  if (address && isIP(address)) headers.set("X-Rate-Limit-Client-IP", address);
}
