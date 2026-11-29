import { createHash } from "node:crypto";
import type { Inquiry, InquiryNotification, Prisma } from "../generated/prisma/client.js";
import { hashToken, type CurrentUser } from "../auth/service.js";
import { ApiError } from "../http/errors.js";
import { privacyDue } from "./validation.js";

export const transactionOptions = { maxWait: 15000, timeout: 15000 };
export const notFound = () => new ApiError(404, "NOT_FOUND", "Inquiry not found.");
export async function staff(tx: Prisma.TransactionClient, actor: CurrentUser, token: string, now: Date, admin = false) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.id}::uuid FOR UPDATE`;
  const user = await tx.user.findUnique({ where: { id: actor.id } });
  const session = await tx.session.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!user || user.accountStatus !== "ACTIVE" || !user.passwordHash || !user.passwordActivatedAt || !session || session.userId !== user.id || session.revokedAt || session.idleExpiresAt <= now || session.absoluteExpiresAt <= now)
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required.");
  if ((admin && user.role !== "ADMINISTRATOR") || !["AGENT", "ADMINISTRATOR"].includes(user.role)) throw new ApiError(403, "FORBIDDEN", "This role cannot perform the operation.");
  return user;
}
// All writers, future deletion and privacy cleanup must lock Property -> Inquiry -> children.
export async function lockInquiry(tx: Prisma.TransactionClient, id: string, lockOwner = false) {
  const initial = await tx.inquiry.findUnique({ where: { id }, select: { propertyId: true } });
  if (!initial) throw notFound();
  let ownerId: string | null = null;
  if (initial.propertyId) {
    const before = await tx.property.findUnique({ where: { id: initial.propertyId }, select: { ownerId: true } });
    if (!before) throw notFound();
    if (lockOwner) await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${before.ownerId}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${initial.propertyId}::uuid FOR UPDATE`;
    const property = await tx.property.findUnique({ where: { id: initial.propertyId }, select: { ownerId: true } });
    if (!property) throw notFound();
    if (lockOwner && property.ownerId !== before.ownerId) throw new ApiError(409, "STALE_RESOURCE", "Property ownership changed; reload before continuing.");
    ownerId = property.ownerId;
  }
  await tx.$queryRaw`SELECT id FROM "Inquiry" WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.inquiry.findUnique({ where: { id } });
  if (!row || row.propertyId !== initial.propertyId) throw notFound();
  return { row, ownerId };
}
export const inquiryEtag = (row: { id: string; version: number }) => `"${createHash("sha256").update(`inquiry:${row.id}:${row.version}`).digest("hex")}"`;
export function inquiryProjection(row: Inquiry, now: Date) {
  const privateExpired = privacyDue(row, now);
  return { id: row.id, propertyId: row.propertyId,
    propertySnapshot: privateExpired || !row.propertyId ? null : { title: row.propertyTitleSnapshot, slug: row.propertySlugSnapshot, reference: row.propertyReferenceSnapshot },
    name: privateExpired ? null : row.name, phone: privateExpired ? null : row.phone, email: privateExpired ? null : row.email, message: privateExpired ? null : row.message,
    inquiryType: row.inquiryType, preferredViewingDate: row.preferredViewingDate?.toISOString().slice(0, 10) ?? null,
    preferredViewingTimeSlot: privateExpired ? null : row.preferredViewingTimeSlot, consentAcceptedAt: row.consentAcceptedAt,
    status: row.status, anonymizedAt: row.anonymizedAt, createdAt: row.createdAt, updatedAt: row.updatedAt, etag: inquiryEtag(row) };
}
export const notificationProjection = (row: InquiryNotification) => ({ id: row.id, recipientKind: row.recipientKind, status: row.status,
  startedAt: row.startedAt, sentAt: row.sentAt, lastErrorCode: row.lastErrorCode, updatedAt: row.updatedAt });
export function ensurePrivateWritable(row: Inquiry, now: Date) {
  if (privacyDue(row, now)) throw new ApiError(409, "PRIVACY_RESTRICTED", "This inquiry is subject to privacy restrictions.");
}
export async function audit(tx: Prisma.TransactionClient, row: Inquiry, actorId: string | null,
  action: "INQUIRY_CREATED" | "INQUIRY_STATUS_CHANGED" | "INQUIRY_NOTE_ADDED" | "INQUIRY_NOTIFICATION_RETRIED") {
  await tx.auditLog.create({ data: { actorId, inquiryId: row.id, propertyId: row.propertyId, action, subjectType: "INQUIRY", subjectReference: row.id,
    summary: { INQUIRY_CREATED: "Inquiry received.", INQUIRY_STATUS_CHANGED: "Inquiry handling status changed.", INQUIRY_NOTE_ADDED: "Private inquiry note added.", INQUIRY_NOTIFICATION_RETRIED: "Inquiry notification retry requested." }[action] } });
}
