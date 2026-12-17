export function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }

function pick(value: Record<string, unknown>, keys: string[]) { return Object.fromEntries(keys.map(key => [key, value[key]])); }

export function agentProjection(value: unknown) {
  if (!object(value) || value.role !== "AGENT" || !["id", "name", "email", "phone", "etag", "createdAt", "updatedAt"].every(key => typeof value[key] === "string") ||
    !["ACTIVE", "DEACTIVATED"].includes(String(value.accountStatus)) || !object(value.invitation) ||
    !["NONE", "PENDING", "EXPIRED", "ACCEPTED"].includes(String(value.invitation.status)) ||
    [value.photoUrl, value.biography, value.passwordActivatedAt, value.invitation.expiresAt].some(field => field !== null && typeof field !== "string"))
    return null;
  const privateDrafts = value.privateDrafts;
  if (privateDrafts !== undefined && (!object(privateDrafts) || !Number.isSafeInteger(privateDrafts.count) || Number(privateDrafts.count) < 0 || typeof privateDrafts.etag !== "string" || !/^"[0-9a-f]{64}"$/.test(privateDrafts.etag)))
    return null;
  return {
    ...pick(value, ["id", "role", "name", "email", "phone", "photoUrl", "biography", "accountStatus", "passwordActivatedAt", "createdAt", "updatedAt", "etag"]),
    invitation: pick(value.invitation, ["expiresAt", "status"]),
    ...(object(privateDrafts) ? { privateDrafts: pick(privateDrafts, ["count", "etag"]) } : {}),
  };
}

export function adminProjection(value: unknown, kind: "agents" | "settings" | "amenities" | "audit-logs") {
  if (kind === "agents")
    return agentProjection(value);
  if (!object(value))
    return null;
  const keys = kind === "settings" ? ["contactEmail", "administratorNotificationEmail", "phone", "whatsappNumber", "address", "updatedAt", "updatedById", "etag"] : kind === "amenities" ? ["id", "name", "iconKey", "isActive", "updatedAt", "etag"] : ["id", "actorId", "action", "subjectType", "subjectReference", "summary", "createdAt"];
  if (keys.some(key => !["string", "boolean"].includes(typeof value[key]) && value[key] !== null))
    return null;
  const result = pick(value, keys);
  if (kind === "settings") {
    if (value.administratorNotificationEmail !== null && typeof value.administratorNotificationEmail !== "string")
      return null;
    if (typeof value.featuredPropertyCount !== "number" || !Number.isInteger(value.featuredPropertyCount) || value.featuredPropertyCount < 0 || value.featuredPropertyCount > 6)
      return null;
    if (!Array.isArray(value.socialLinks) || value.socialLinks.length > 10)
      return null;
    const socialLinks = value.socialLinks.map(link => object(link) && typeof link.label === "string" && typeof link.url === "string" ? pick(link, ["label", "url"]) : null);
    if (socialLinks.includes(null))
      return null;
    return { ...result, featuredPropertyCount: value.featuredPropertyCount, socialLinks };
  }
  return result;
}
