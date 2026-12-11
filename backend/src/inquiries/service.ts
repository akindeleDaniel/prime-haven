import { InquiryPrivacyService } from "./privacy.js";
import { createHmac, randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "../generated/prisma/client.js";
import type { CurrentUser } from "../auth/service.js";
import { parseInput } from "../auth/validation.js";
import { ApiError } from "../http/errors.js";
import { parseId } from "../properties/validation.js";
import { publicVisibility } from "../public/service.js";
import { InquiryNotifications } from "./notifications.js";
import { type InquiryMailer, ResendInquiryMailer } from "./email.js";
import { audit, ensurePrivateWritable, inquiryEtag, inquiryProjection, lockInquiry, notFound, staff, transactionOptions } from "./persistence.js";
import { canonicalMessage, noteSchema, pageSchema, parseList, parseSubmission, privacyDue, queryValues, statusSchema } from "./validation.js";

const pagination = (page: number, pageSize: number, total: number) => ({ page, pageSize, total, totalPages: Math.ceil(total / pageSize) });

export class InquiryService {
  readonly notifications: InquiryNotifications;

  readonly privacy: InquiryPrivacyService;

  constructor(private db: PrismaClient, private duplicateKey: string, mailer: InquiryMailer = new ResendInquiryMailer(), private clock = () => new Date()) {
    if (duplicateKey.length < 32)
      throw new Error("Inquiry duplicate protection requires a strong server key.");
    this.notifications = new InquiryNotifications(db, mailer, clock);
    this.privacy = new InquiryPrivacyService(db, clock);
  }

  async submit(input: unknown) {
    const now = this.clock(), data = parseSubmission(input, now);
    const digest = (kind: string, value: string) => createHmac("sha256", this.duplicateKey).update(`inquiry:${kind}:${value}`).digest("hex");
    const senderHmac = digest("sender", data.phone), messageHmac = digest("message", canonicalMessage(data.message));
    const result = await this.db.$transaction(async (tx) => {
      // Bounded, opportunistic removal of expired hashes, with no raw sender/message retention.
      await tx.$executeRaw`DELETE FROM "InquiryDuplicateGuard" WHERE id IN
        (SELECT id FROM "InquiryDuplicateGuard" WHERE "expiresAt" <= ${now} ORDER BY "expiresAt", id LIMIT 25 FOR UPDATE SKIP LOCKED)`;
      let snapshot: {
        title: string | null;
        slug: string | null;
        reference: string;
      } | null = null;
      if (data.propertyId) {
        const initial = await tx.property.findUnique({ where: { id: data.propertyId }, select: { ownerId: true } });
        if (!initial)
          throw new ApiError(404, "NOT_FOUND", "Property not found.");
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${initial.ownerId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${data.propertyId}::uuid FOR UPDATE`;
        snapshot = await tx.property.findFirst({ where: { AND: [publicVisibility(), { id: data.propertyId, ownerId: initial.ownerId }] }, select: { title: true, slug: true, reference: true } });
        if (!snapshot)
          throw new ApiError(404, "NOT_FOUND", "Property not found.");
      }
      const guardId = randomUUID(), expiresAt = new Date(now.getTime() + 600000);
      const guards = await tx.$queryRaw<{
        id: string;
      }[]> `INSERT INTO "InquiryDuplicateGuard" (id,"senderHmac","messageHmac","createdAt","expiresAt")
        VALUES (${guardId}::uuid,${senderHmac},${messageHmac},${now},${expiresAt}) ON CONFLICT ("senderHmac","messageHmac")
        DO UPDATE SET "createdAt" = EXCLUDED."createdAt", "expiresAt" = EXCLUDED."expiresAt"
        WHERE "InquiryDuplicateGuard"."expiresAt" <= ${now} RETURNING id`;
      if (!guards.length)
        throw new ApiError(409, "DUPLICATE_INQUIRY", "This inquiry was recently received.");
      const row = await tx.inquiry.create({
        data: {
          propertyId: data.propertyId ?? null, name: data.name, phone: data.phone, email: data.email,
          message: data.message, inquiryType: data.inquiryType, consentAcceptedAt: now, createdAt: now,
          propertyTitleSnapshot: snapshot?.title, propertySlugSnapshot: snapshot?.slug, propertyReferenceSnapshot: snapshot?.reference,
          preferredViewingDate: data.preferredViewingDate ? new Date(data.preferredViewingDate) : null, preferredViewingTimeSlot: data.preferredViewingTimeSlot,
          notifications: { create: [...(data.propertyId ? ["OWNING_AGENT" as const] : []), "ADMINISTRATOR" as const, "VISITOR" as const].map(recipientKind => ({ recipientKind, createdAt: now })) },
        }, include: { notifications: { select: { id: true } } }
      });
      await tx.inquiryDuplicateGuard.update({ where: { id: guards[0]!.id }, data: { inquiryId: row.id } });
      await audit(tx, row, null, "INQUIRY_CREATED");
      return { id: row.id, notificationIds: row.notifications.map(item => item.id) };
    }, transactionOptions);
    await this.notifications.enqueueInitial(result.id, result.notificationIds);
    return { id: result.id, status: "NEW" as const, message: "Your inquiry has been received." };
  }

  private async authorized(tx: Prisma.TransactionClient, actor: CurrentUser, token: string, id: string, admin = false) {
    const user = await staff(tx, actor, token, this.clock, admin);
    const scope = await lockInquiry(tx, id);
    if (user.role !== "ADMINISTRATOR" && scope.ownerId !== user.id)
      throw notFound();
    return scope.row;
  }

  async read(actor: CurrentUser, token: string, inputId: unknown) {
    const id = parseId(inputId);
    return this.db.$transaction(async (tx) => inquiryProjection(await this.authorized(tx, actor, token, id), this.clock()), transactionOptions);
  }

  async list(actor: CurrentUser, token: string, params: URLSearchParams, admin = false) {
    const query = parseList(params, admin);
    return this.db.$transaction(async (tx) => {
      const user = await staff(tx, actor, token, this.clock, admin);
      if (!admin && user.role !== "AGENT")
        throw new ApiError(403, "FORBIDDEN", "An Agent account is required.");
      if (!admin && query.propertyId && !await tx.property.findFirst({ where: { id: query.propertyId, ownerId: user.id }, select: { id: true } }))
        throw notFound();
      const where: Prisma.InquiryWhereInput = {
        status: query.status, propertyId: query.propertyId, inquiryType: query.inquiryType,
        ...(!admin ? { property: { ownerId: user.id } } : query.agentId ? { property: { ownerId: query.agentId } } : {}),
        createdAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lt: new Date(query.to) } : {}) }
      };
      const data = await tx.inquiry.findMany({
        where, orderBy: [{ createdAt: query.sort === "created_asc" ? "asc" : "desc" }, { id: query.sort === "created_asc" ? "asc" : "desc" }],
        take: query.pageSize, skip: (query.page - 1) * query.pageSize
      });
      const total = await tx.inquiry.count({ where });
      return { data: data.map(row => inquiryProjection(row, this.clock())), pagination: pagination(query.page, query.pageSize, total) };
    }, transactionOptions);
  }

  async status(actor: CurrentUser, token: string, inputId: unknown, input: unknown, ifMatch?: string) {
    const id = parseId(inputId), data = parseInput(statusSchema, input);
    return this.db.$transaction(async (tx) => {
      const row = await this.authorized(tx, actor, token, id);
      ensurePrivateWritable(row, this.clock());
      if (!ifMatch)
        throw new ApiError(428, "PRECONDITION_REQUIRED", "If-Match is required.");
      if (ifMatch !== inquiryEtag(row))
        throw new ApiError(412, "STALE_RESOURCE", "Read the latest inquiry before changing it.");
      if (data.status === row.status)
        return inquiryProjection(row, this.clock());
      const allowed = data.status === "CLOSED" || (row.status === "NEW" && data.status === "CONTACTED") ||
        (row.status === "CLOSED" && data.status === "CONTACTED") || (["NEW", "CONTACTED"].includes(row.status) && data.status === "VIEWING_SCHEDULED" && data.viewingAgreed);
      if (!allowed)
        throw new ApiError(409, "INVALID_TRANSITION", "This inquiry status transition requires a valid action and viewing agreement where applicable.");
      if (data.status !== "VIEWING_SCHEDULED" && data.viewingAgreed)
        throw new ApiError(422, "VALIDATION_FAILED", "Viewing agreement applies only when scheduling a viewing.");
      const updated = await tx.inquiry.update({ where: { id }, data: { status: data.status, version: { increment: 1 } } });
      await audit(tx, updated, actor.id, "INQUIRY_STATUS_CHANGED");
      return inquiryProjection(updated, this.clock());
    }, transactionOptions);
  }

  async notes(actor: CurrentUser, token: string, inputId: unknown, params: URLSearchParams) {
    const id = parseId(inputId), query = parseInput(pageSchema, queryValues(params));
    return this.db.$transaction(async (tx) => {
      const row = await this.authorized(tx, actor, token, id), expired = privacyDue(row, this.clock());
      const rows = await tx.inquiryNote.findMany({
        where: { inquiryId: id }, select: { id: true, body: true, createdAt: true, author: { select: { id: true, name: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: query.pageSize, skip: (query.page - 1) * query.pageSize
      });
      const total = await tx.inquiryNote.count({ where: { inquiryId: id } });
      return { data: rows.map(note => ({ ...note, body: expired ? null : note.body })), pagination: pagination(query.page, query.pageSize, total) };
    }, transactionOptions);
  }

  async addNote(actor: CurrentUser, token: string, inputId: unknown, input: unknown) {
    const id = parseId(inputId), data = parseInput(noteSchema, input);
    return this.db.$transaction(async (tx) => {
      const row = await this.authorized(tx, actor, token, id);
      ensurePrivateWritable(row, this.clock());
      const note = await tx.inquiryNote.create({
        data: { inquiryId: id, authorId: actor.id, body: data.body },
        select: { id: true, body: true, createdAt: true, author: { select: { id: true, name: true } } }
      });
      await audit(tx, row, actor.id, "INQUIRY_NOTE_ADDED");
      return note;
    }, transactionOptions);
  }
}
