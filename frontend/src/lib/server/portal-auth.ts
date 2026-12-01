import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { configuration } from "./auth";

export type StaffUser = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: "AGENT" | "ADMINISTRATOR";
  photoUrl: string | null;
  biography: string | null;
};

function isStaffUser(value: unknown): value is StaffUser {
  if (!value || typeof value !== "object") return false;
  const user = value as Record<string, unknown>;
  return ["id", "name", "email", "phone"].every(key => typeof user[key] === "string") &&
    ["photoUrl", "biography"].every(key => user[key] === null || typeof user[key] === "string") &&
    (user.role === "AGENT" || user.role === "ADMINISTRATOR");
}

async function currentStaff(): Promise<StaffUser | null> {
  const config = configuration();
  const incoming = await headers();
  const occurrences = (incoming.get("cookie") ?? "").split(";").filter(part => part.trim().split("=", 1)[0] === config.cookie);
  if (occurrences.length > 1) return null;
  const token = (await cookies()).get(config.cookie)?.value;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;

  const response = await fetch(`${config.api}/api/v1/me`, {
    headers: { "X-BFF-Key": config.key, Authorization: `Bearer ${token}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return null;
  const payload: unknown = await response.json().catch(() => null);
  if (!payload || typeof payload !== "object" || !("data" in payload) || !isStaffUser(payload.data)) return null;
  return payload.data;
}

export async function requireStaffRole(role: StaffUser["role"]): Promise<StaffUser> {
  let user: StaffUser | null = null;
  try { user = await currentStaff(); } catch { /* An unavailable auth service cannot grant access. */ }
  if (!user) redirect("/staff/sign-in?reason=session");
  if (user.role !== role) redirect(user.role === "ADMINISTRATOR" ? "/admin" : "/agent");
  return user;
}
