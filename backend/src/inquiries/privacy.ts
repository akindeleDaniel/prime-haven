import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Inquiry, Prisma, PrismaClient } from "../generated/prisma/client.js";
import { hashToken, type CurrentUser } from "../auth/service.js";
import { parseInput } from "../auth/validation.js";
import { precondition } from "../admin/common.js";
import { ApiError } from "../http/errors.js";
import { parseId } from "../properties/validation.js";
import { inquiryEtag, lockInquiry, staff, transactionOptions } from "./persistence.js";
import { privacyDue } from "./validation.js";

export const deletionSchema = z.strictObject({ verification: z.strictObject({ confirmed: z.literal(true), reference: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }) });

export const privacyRecordSchema = z.strictObject({ inquiryId: z.string().uuid(), action: z.enum(["INQUIRY_ANONYMIZED", "INQUIRY_DELETED"]), occurredAt: z.string().datetime() });

export type PrivacyRecord = z.infer<typeof privacyRecordSchema>;

const missing = (error: unknown) => error instanceof ApiError && error.status === 404;

const safeReference = (reference: string | null) => reference && /^PH-[0-9]+$/.test(reference) ? reference : null;

const emptyContact = { name: null, phone: null, email: null, message: null, preferredViewingTimeSlot: null, propertyTitleSnapshot: null, propertySlugSnapshot: null };

// Maintenance may sanitize old audit text; ordinary users have no audit mutation API.
async function sanitizeHistory(tx: Prisma.TransactionClient, id: string) {
  await tx.auditLog.updateMany({
    where: { OR: [{ inquiryId: id }, { subjectType: "INQUIRY", subjectReference: id }] }, data: {
      subjectType: "INQUIRY", subjectReference: id, summary: "Non-identifying inquiry history retained after privacy cleanup."
    }
  });
}

async function cancelNotifications(tx: Prisma.TransactionClient, id: string) {
  // Retain only non-identifying delivery outcome/history. Clear claim/error/timing data even for SENT.
  await tx.inquiryNotification.updateMany({ where: { inquiryId: id, status: { not: "SENT" } }, data: { status: "CANCELLED", sendToken: null, startedAt: null, sentAt: null, lastErrorCode: null } });
  await tx.inquiryNotification.updateMany({ where: { inquiryId: id, status: "SENT" }, data: { sendToken: null, startedAt: null, lastErrorCode: null } });
}

function historySummary(row: Inquiry, operation: "anonymised" | "deleted") {
  return `Inquiry ${operation}; type ${row.inquiryType}; status ${row.status}; received ${row.createdAt.toISOString()}; property ${safeReference(row.propertyReferenceSnapshot) ?? "none"}.`;
}

export class InquiryPrivacyService {
  constructor(private db: PrismaClient, private clock = () => new Date()) { }
  // Protected operator tooling only. The web API cannot issue its own verification.
  async authorizeDeletion(administratorInput: unknown, inquiryInput: unknown, ifMatch: string) {
    const administratorId = parseId(administratorInput), inquiryId = parseId(inquiryInput);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${administratorId}::uuid FOR UPDATE`;
      const administrator = await tx.user.findUnique({ where: { id: administratorId } });
      if (!administrator || administrator.role !== "ADMINISTRATOR" || administrator.accountStatus !== "ACTIVE" || !administrator.passwordHash || !administrator.passwordActivatedAt)
        throw new ApiError(403, "FORBIDDEN", "An eligible Administrator is required.");
      const { row } = await lockInquiry(tx, inquiryId);
      precondition(inquiryEtag(row), ifMatch);
      const now = this.clock(), reference = randomBytes(32).toString("base64url"), expiresAt = new Date(now.getTime() + 3600000);
      await tx.inquiryDeletionVerification.deleteMany({ where: { inquiryId } });
      await tx.inquiryDeletionVerification.create({ data: { referenceHash: hashToken(reference), inquiryId, administratorId, inquiryVersion: row.version, createdAt: now, expiresAt } });
      return { reference, expiresAt };
    }, transactionOptions);
  }

  async deleteVerified(actor: CurrentUser, token: string, inputId: unknown, input: unknown, ifMatch?: string) {
    const id = parseId(inputId), data = parseInput(deletionSchema, input);
    await this.db.$transaction(async (tx) => {
      await staff(tx, actor, token, this.clock, true);
      const { row } = await lockInquiry(tx, id);
      precondition(inquiryEtag(row), ifMatch);
      const consumed = await tx.inquiryDeletionVerification.deleteMany({ where: { referenceHash: hashToken(data.verification.reference), inquiryId: id, administratorId: actor.id, inquiryVersion: row.version, expiresAt: { gt: this.clock() } } });
      if (consumed.count !== 1)
        throw new ApiError(422, "INVALID_VERIFICATION", "A current operator-issued verification reference is required.");
      await this.deleteLocked(tx, row, actor.id, this.clock());
    }, transactionOptions);
  }

  private async deleteLocked(tx: Prisma.TransactionClient, row: Inquiry, actorId: string | null, at: Date) {
    await cancelNotifications(tx, row.id);
    await sanitizeHistory(tx, row.id);
    await tx.inquiryNotification.deleteMany({ where: { inquiryId: row.id } });
    await tx.inquiryNote.deleteMany({ where: { inquiryId: row.id } });
    await tx.auditLog.create({ data: { actorId, inquiryId: row.id, propertyId: row.propertyId, action: "INQUIRY_DELETED", subjectType: "INQUIRY", subjectReference: row.id, summary: historySummary(row, "deleted"), createdAt: at } });
    await tx.inquiry.delete({ where: { id: row.id } });
  }

  private async anonymizeLocked(tx: Prisma.TransactionClient, row: Inquiry, at: Date) {
    await cancelNotifications(tx, row.id);
    await tx.inquiryNote.updateMany({ where: { inquiryId: row.id, body: { not: null } }, data: { body: null } });
    await tx.inquiryDeletionVerification.deleteMany({ where: { inquiryId: row.id } });
    await tx.inquiryDuplicateGuard.deleteMany({ where: { inquiryId: row.id } });
    await sanitizeHistory(tx, row.id);
    const anonymizedAt = row.anonymizedAt ?? at;
    await tx.inquiry.update({ where: { id: row.id }, data: { ...emptyContact, propertyReferenceSnapshot: safeReference(row.propertyReferenceSnapshot), anonymizedAt, version: { increment: 1 } } });
    if (!row.anonymizedAt)
      await tx.auditLog.create({ data: { inquiryId: row.id, propertyId: row.propertyId, action: "INQUIRY_ANONYMIZED", subjectType: "INQUIRY", subjectReference: row.id, summary: historySummary(row, "anonymised"), createdAt: at } });
  }

  async candidates(limit = 100) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500)
      throw new Error("Retention batch must be 1-500.");
    const now = this.clock();
    return this.db.$queryRaw<{
      id: string;
    }[]> `SELECT i.id FROM "Inquiry" i WHERE
      (i."anonymizedAt" IS NULL AND (i."createdAt" AT TIME ZONE 'UTC') + INTERVAL '24 months' <= (${now}::timestamptz AT TIME ZONE 'UTC'))
      OR (i."anonymizedAt" IS NOT NULL AND (i.name IS NOT NULL OR i.phone IS NOT NULL OR i.email IS NOT NULL OR i.message IS NOT NULL
        OR i."preferredViewingTimeSlot" IS NOT NULL OR i."propertyTitleSnapshot" IS NOT NULL OR i."propertySlugSnapshot" IS NOT NULL
        OR EXISTS (SELECT 1 FROM "InquiryNote" n WHERE n."inquiryId"=i.id AND n.body IS NOT NULL)
        OR EXISTS (SELECT 1 FROM "InquiryNotification" n WHERE n."inquiryId"=i.id AND (n.status NOT IN ('SENT','CANCELLED') OR n."sendToken" IS NOT NULL OR n."startedAt" IS NOT NULL OR n."lastErrorCode" IS NOT NULL))))
      ORDER BY i."createdAt", i.id LIMIT ${limit}`;
  }

  async runBatch(limit = 100, beforeCandidate: () => Promise<void> = async () => { }) {
    const candidates = await this.candidates(limit);
    let anonymized = 0, missingRows = 0;
    for (const candidate of candidates) {
      await beforeCandidate();
      try {
        const changed = await this.db.$transaction(async (tx) => {
          const { row } = await lockInquiry(tx, candidate.id);
          if (!privacyDue(row, this.clock()))
            return false;
          // Concurrent runners serialize here; clean anonymized rows require no further write.
          const dirty = !row.anonymizedAt || Object.keys(emptyContact).some(key => row[key as keyof typeof emptyContact] !== null)
            || await tx.inquiryNote.count({ where: { inquiryId: row.id, body: { not: null } } }) > 0
            || await tx.inquiryNotification.count({ where: { inquiryId: row.id, OR: [{ status: { notIn: ["SENT", "CANCELLED"] } }, { sendToken: { not: null } }, { startedAt: { not: null } }, { lastErrorCode: { not: null } }] } }) > 0;
          if (!dirty)
            return false;
          await this.anonymizeLocked(tx, row, this.clock());
          return true;
        }, transactionOptions);
        if (changed)
          anonymized++;
      } catch (error) {
        if (missing(error))
          missingRows++;
        else
          throw error;
      }
    }
    // Fingerprints and verification capabilities are short-lived; no contact values are needed for expiry cleanup.
    await this.db.$executeRaw`DELETE FROM "InquiryDuplicateGuard" WHERE id IN (SELECT id FROM "InquiryDuplicateGuard" WHERE "expiresAt" <= ${this.clock()} ORDER BY "expiresAt", id LIMIT ${limit})`;
    await this.db.$executeRaw`DELETE FROM "InquiryDeletionVerification" WHERE "referenceHash" IN (SELECT "referenceHash" FROM "InquiryDeletionVerification" WHERE "expiresAt" <= ${this.clock()} ORDER BY "expiresAt", "referenceHash" LIMIT ${limit})`;
    return { examined: candidates.length, anonymized, missing: missingRows };
  }
  // Read-only, bounded pages for a protected independent privacy ledger export.
  async records(after?: string, limit = 500, client: Pick<PrismaClient, "auditLog"> = this.db): Promise<{
    data: PrivacyRecord[];
    next: string | null;
  }> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500)
      throw new Error("Invalid ledger page size.");
    const rows = await client.auditLog.findMany({
      where: { action: { in: ["INQUIRY_ANONYMIZED", "INQUIRY_DELETED"] }, ...(after ? { id: { gt: parseId(after) } } : {}) }, orderBy: { id: "asc" }, take: limit,
      select: { id: true, subjectReference: true, action: true, createdAt: true }
    });
    return { data: rows.map(row => privacyRecordSchema.parse({ inquiryId: row.subjectReference, action: row.action, occurredAt: row.createdAt.toISOString() })), next: rows.length === limit ? rows.at(-1)!.id : null };
  }
  // Invoke only on an isolated restore before traffic/notifications. No trust in backup privacy state.
  async reconcile(input: unknown) {
    const record = parseInput(privacyRecordSchema, input);
    try {
      await this.db.$transaction(async (tx) => {
        const { row } = await lockInquiry(tx, record.inquiryId);
        if (record.action === "INQUIRY_DELETED")
          await this.deleteLocked(tx, row, null, new Date(record.occurredAt));
        else
          await this.anonymizeLocked(tx, row, new Date(record.occurredAt));
      }, transactionOptions);
      return { found: true };
    } catch (error) {
      if (missing(error))
        return { found: false };
      throw error;
    }
  }
}
