export const auditActions = [
  "SIGN_IN_SUCCEEDED", "SIGN_IN_FAILED", "SIGNED_OUT", "PROFILE_UPDATED", "INQUIRY_ANONYMIZED", "INQUIRY_DELETED",
  "AGENT_CREATED", "INVITATION_ISSUED", "PASSWORD_ACTIVATED", "PASSWORD_RESET_REQUESTED", "PASSWORD_RESET", "PASSWORD_CHANGED", "EMAIL_OTP_SETTING_CHANGED",
  "PROPERTY_CREATED", "PROPERTY_EDITED", "PROPERTY_DUPLICATED", "PROPERTY_SUBMITTED", "PROPERTY_APPROVED", "PROPERTY_REJECTED",
  "PROPERTY_STATUS_CHANGED", "INQUIRY_CREATED", "INQUIRY_STATUS_CHANGED", "INQUIRY_NOTE_ADDED", "INQUIRY_NOTIFICATION_RETRIED",
  "ACCOUNT_DEACTIVATED", "ACCOUNT_REACTIVATED", "PROPERTY_BADGES_CHANGED", "PROPERTY_REASSIGNED", "PROPERTY_DELETED",
  "SETTINGS_UPDATED", "AMENITY_CREATED", "AMENITY_UPDATED", "AMENITY_DELETED",
] as const;

export const auditSubjects = ["USER", "SECURITY", "PROPERTY", "INQUIRY", "SETTINGS", "AMENITY"] as const;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dateValue(value: unknown, end: boolean) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value)
    return null;
  const day = end ? new Date(parsed + 86400000).toISOString().slice(0, 10) : value;
  return `${day}T00:00:00+01:00`;
}

export function auditQuery(input: Record<string, string | string[] | undefined>) {
  const query = new URLSearchParams({ page: "1", pageSize: "20", sort: "created_desc" });
  if (typeof input.page === "string" && /^[1-9]\d{0,5}$/.test(input.page))
    query.set("page", input.page);
  if (typeof input.actorId === "string" && uuid.test(input.actorId))
    query.set("actorId", input.actorId);
  if (typeof input.action === "string" && auditActions.some(action => action === input.action))
    query.set("action", input.action);
  if (typeof input.subjectType === "string" && auditSubjects.some(subject => subject === input.subjectType))
    query.set("subjectType", input.subjectType);
  if (typeof input.subjectReference === "string" && input.subjectReference.trim() && input.subjectReference.length <= 120)
    query.set("subjectReference", input.subjectReference.trim());
  const from = dateValue(input.fromDate, false), to = dateValue(input.toDate, true);
  if (from)
    query.set("from", from);
  if (to && (!from || Date.parse(from) < Date.parse(to)))
    query.set("to", to);
  if (input.sort === "created_asc")
    query.set("sort", input.sort);
  return query.toString();
}

export type AuditLog = {
  id: string;
  actorId: string | null;
  action: string;
  subjectType: string;
  subjectReference: string | null;
  summary: string;
  createdAt: string;
};
