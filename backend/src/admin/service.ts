import { Prisma, type PrismaClient, type Amenity } from "../generated/prisma/client.js";
import { revokeUserSessions, type CurrentUser } from "../auth/service.js";
import { staff } from "../auth/authorization.js";
import { agentInclude, agentProjection } from "../auth/agents.js";
import { parseInput } from "../auth/validation.js";
import { ApiError } from "../http/errors.js";
import { parseId } from "../properties/validation.js";
import { featuredLock, lockUsers, pagination, precondition, resourceEtag } from "./common.js";
import { accountSchema, amenityCreate, amenityDeletion, amenityPatch, parseAgentQuery, parseAmenityQuery, parseAuditQuery, privateDraftRecovery, settingsPatch } from "./validation.js";
import { settingsProjection } from "./settings.js";
import { settingsSchema } from "../public/validation.js";

const options = { maxWait: 15000, timeout: 15000 };

const missing = () => new ApiError(404, "NOT_FOUND", "Resource not found.");
const privateDraftWhere = (ownerId: string): Prisma.PropertyWhereInput => ({ ownerId, submittedAt: null, publishedAt: null });

async function privateDraftSnapshot(tx: Prisma.TransactionClient, ownerId: string) {
  const rows = await tx.property.findMany({
    where: privateDraftWhere(ownerId),
    select: { id: true, version: true, reference: true },
    orderBy: { id: "asc" },
  });
  return { rows, count: rows.length, etag: resourceEtag("private-drafts", rows.map(({ id, version }) => [id, version])) };
}

async function transferPrivateDrafts(tx: Prisma.TransactionClient, actorId: string, sourceId: string, targetId: string, expectedEtag: string) {
  if (sourceId === targetId)
    throw new ApiError(400, "INVALID_RECIPIENT", "Choose another active agent.");
  const target = await tx.user.findFirst({ where: { id: targetId, role: "AGENT", accountStatus: "ACTIVE", passwordActivatedAt: { not: null } } });
  if (!target?.passwordHash)
    throw new ApiError(409, "RECIPIENT_UNAVAILABLE", "Choose an active agent with an activated account.");
  const initial = await privateDraftSnapshot(tx, sourceId);
  precondition(initial.etag, expectedEtag);
  for (const row of initial.rows) {
    await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${row.id}::uuid FOR UPDATE`;
  }
  const current = await privateDraftSnapshot(tx, sourceId);
  precondition(current.etag, expectedEtag);
  for (const row of current.rows) {
    await tx.property.update({ where: { id: row.id }, data: { ownerId: targetId, version: { increment: 1 } } });
    // Audit only the existing reference, never the private title or listing contents.
    await tx.auditLog.create({ data: {
      actorId, propertyId: row.id, action: "PROPERTY_REASSIGNED", subjectType: "PROPERTY", subjectReference: row.reference,
      summary: "Private draft reassigned during account recovery.",
    } });
  }
  return current.count;
}

export const amenityProjection = (row: Amenity) => ({ id: row.id, name: row.name, iconKey: row.iconKey, isActive: row.isActive, updatedAt: row.updatedAt, etag: resourceEtag("amenity", [row.id, row.version]) });

const publishedCount = (rows: { property: { status: string } }[]) => rows.filter(row => ["PUBLISHED", "UNDER_OFFER"].includes(row.property.status)).length;

async function lockedAmenityAssociations(tx: Prisma.TransactionClient, id: string) {
  // Property writers lock the Property before taking an Amenity share lock. Keep that order here.
  const initial = await tx.propertyAmenity.findMany({ where: { amenityId: id }, select: { propertyId: true }, orderBy: { propertyId: "asc" } });
  if (initial.length) {
    const ids = initial.map(row => Prisma.sql`${row.propertyId}::uuid`);
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "Property" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`);
  }
  await tx.$queryRaw`SELECT id FROM "Amenity" WHERE id = ${id}::uuid FOR UPDATE`;
  const current = await tx.propertyAmenity.findMany({
    where: { amenityId: id }, select: { propertyId: true, property: { select: { status: true } } }, orderBy: { propertyId: "asc" }
  });
  if (current.length !== initial.length || current.some((row, index) => row.propertyId !== initial[index]?.propertyId))
    throw new ApiError(409, "AMENITY_ASSOCIATIONS_CHANGED", "Affected properties changed. Reload the amenity and try again.");
  return current;
}

const nameConflict = (error: unknown): never => {
  if (error && typeof error === "object" && "code" in error && error.code === "P2002")
    throw new ApiError(409, "NAME_IN_USE", "An amenity with this name already exists.");
  throw error;
};

export class AdministrationService {
  constructor(private db: PrismaClient, private clock = () => new Date()) { }

  async agents(actor: CurrentUser, token: string, params: URLSearchParams) {
    const query = parseAgentQuery(params);
    return this.db.$transaction(async (tx) => {
      await staff(tx, actor, token, this.clock, true);
      const where: Prisma.UserWhereInput = {
        role: "AGENT", accountStatus: query.accountStatus,
        ...(query.activated ? { passwordActivatedAt: query.activated === "true" ? { not: null } : null } : {})
      };
      const rows = await tx.user.findMany({
        where, include: agentInclude, take: query.pageSize, skip: (query.page - 1) * query.pageSize,
        orderBy: query.sort === "name_asc" ? [{ name: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }]
      });
      return { data: rows.map(row => agentProjection(row, this.clock())), pagination: pagination(query.page, query.pageSize, await tx.user.count({ where })) };
    }, { ...options, isolationLevel: "RepeatableRead" });
  }

  async agent(actor: CurrentUser, token: string, inputId: unknown) {
    const id = parseId(inputId);
    return this.db.$transaction(async (tx) => {
      await staff(tx, actor, token, this.clock, true);
      const row = await tx.user.findFirst({ where: { id, role: "AGENT" }, include: agentInclude });
      if (!row)
        throw missing();
      const { count, etag } = await privateDraftSnapshot(tx, id);
      return { ...agentProjection(row, this.clock()), privateDrafts: { count, etag } };
    }, options);
  }

  async accountStatus(actor: CurrentUser, token: string, inputId: unknown, input: unknown, ifMatch?: string) {
    const id = parseId(inputId), data = parseInput(accountSchema, input);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706001::bigint)`;
      const target = await tx.user.findUnique({ where: { id }, select: { role: true } });
      if (target?.role !== "AGENT")
        throw missing();
      await featuredLock(tx);
      await lockUsers(tx, [actor.id, id, ...(data.privateDraftTargetAgentId ? [data.privateDraftTargetAgentId] : [])]);
      const now = this.clock();
      await staff(tx, actor, token, this.clock, true);
      const row = await tx.user.findFirst({ where: { id, role: "AGENT" }, include: agentInclude });
      if (!row)
        throw missing();
      precondition(agentProjection(row, now).etag, ifMatch);
      if (row.accountStatus === data.accountStatus)
        return agentProjection(row, now);
      if (data.accountStatus === "DEACTIVATED") {
        if (data.mode === "EMERGENCY" && data.privateDraftDisposition === "REASSIGN")
          throw new ApiError(400, "EMERGENCY_PRESERVES_DRAFTS", "Emergency deactivation preserves private drafts. Reassign them after access is revoked.");
        if (data.mode === "NORMAL") {
          const privateDrafts = await privateDraftSnapshot(tx, id);
          if (privateDrafts.count && (!data.privateDraftDisposition || !data.privateDraftsEtag))
            throw new ApiError(409, "PRIVATE_DRAFT_CHOICE_REQUIRED", "Reload the private draft count and choose preservation or reassignment.");
          if (data.privateDraftsEtag)
            precondition(privateDrafts.etag, data.privateDraftsEtag);
        }
        if (data.mode === "NORMAL" && await tx.property.count({ where: { ownerId: id, OR: [{ submittedAt: { not: null } }, { publishedAt: { not: null } }] } }))
          throw new ApiError(409, "PROPERTIES_REQUIRE_REASSIGNMENT", "Reassign submitted properties, including archived records, before normal deactivation.");
        if (data.privateDraftDisposition === "REASSIGN")
          await transferPrivateDrafts(tx, actor.id, id, data.privateDraftTargetAgentId!, data.privateDraftsEtag!);
        await revokeUserSessions(tx, id, now);
        await tx.emailOtpChallenge.updateMany({ where: { userId: id, consumedAt: null, revokedAt: null }, data: { revokedAt: now } });
        await tx.invitation.updateMany({ where: { userId: id, consumedAt: null, revokedAt: null }, data: { revokedAt: now } });
        await tx.passwordResetToken.updateMany({ where: { userId: id, consumedAt: null, revokedAt: null }, data: { revokedAt: now } });
        if (data.mode === "EMERGENCY") {
          const properties = await tx.property.findMany({ where: { ownerId: id }, select: { id: true }, orderBy: { id: "asc" } });
          for (const property of properties) {
            await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${property.id}::uuid FOR UPDATE`;
            const previous = await tx.property.findUniqueOrThrow({ where: { id: property.id } });
            const publicStatus = ["PUBLISHED", "UNDER_OFFER"].includes(previous.status);
            if (!publicStatus && !previous.featured)
              continue;
            await tx.property.update({ where: { id: property.id }, data: { ...(publicStatus ? { status: "DRAFT", rejectionReason: data.reason! } : {}), featured: false, featuredAt: null, version: { increment: 1 } } });
            await tx.auditLog.create({
              data: {
                actorId: actor.id, propertyId: property.id, action: "PROPERTY_STATUS_CHANGED", subjectType: "PROPERTY", subjectReference: previous.reference,
                summary: `Property ${previous.status} -> ${publicStatus ? "DRAFT" : previous.status}; security deactivation; Featured cleared.`
              }
            });
          }
        }
      }
      const updated = await tx.user.update({ where: { id }, data: { accountStatus: data.accountStatus, deactivatedAt: data.accountStatus === "DEACTIVATED" ? now : null, version: { increment: 1 } }, include: agentInclude });
      await tx.auditLog.create({
        data: {
          actorId: actor.id, affectedUserId: id, action: data.accountStatus === "ACTIVE" ? "ACCOUNT_REACTIVATED" : "ACCOUNT_DEACTIVATED", subjectType: "USER", subjectReference: id,
          summary: data.accountStatus === "ACTIVE" ? "Agent account reactivated without restoring sessions or publication." : `Agent account deactivated (${data.mode}); sessions revoked.`
        }
      });
      return agentProjection(updated, now);
    }, options);
  }

  async recoverPrivateDrafts(actor: CurrentUser, token: string, inputId: unknown, input: unknown, ifMatch?: string) {
    const id = parseId(inputId), data = parseInput(privateDraftRecovery, input);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706001::bigint)`;
      await lockUsers(tx, [actor.id, id, data.targetAgentId]);
      await staff(tx, actor, token, this.clock, true);
      const row = await tx.user.findFirst({ where: { id, role: "AGENT", accountStatus: "DEACTIVATED" }, include: agentInclude });
      if (!row)
        throw missing();
      precondition(agentProjection(row, this.clock()).etag, ifMatch);
      const count = await transferPrivateDrafts(tx, actor.id, id, data.targetAgentId, data.privateDraftsEtag);
      if (!count)
        throw new ApiError(409, "NO_PRIVATE_DRAFTS", "There are no private drafts to reassign.");
      const updated = await tx.user.update({ where: { id }, data: { version: { increment: 1 } }, include: agentInclude });
      return { ...agentProjection(updated, this.clock()), privateDrafts: { count: 0, etag: (await privateDraftSnapshot(tx, id)).etag } };
    }, options);
  }

  async settings(actor: CurrentUser, token: string) {
    return this.db.$transaction(async (tx) => {
      await staff(tx, actor, token, this.clock, true);
      const row = await tx.siteSettings.findUnique({ where: { id: 1 } });
      if (!row)
        throw new ApiError(503, "SETTINGS_UNAVAILABLE", "Initialize website settings before use.");
      return settingsProjection(row);
    }, options);
  }

  async updateSettings(actor: CurrentUser, token: string, input: unknown, ifMatch?: string) {
    const data = parseInput(settingsPatch, input);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706003::bigint)`;
      await staff(tx, actor, token, this.clock, true);
      await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id = 1 FOR UPDATE`;
      const row = await tx.siteSettings.findUnique({ where: { id: 1 } });
      if (!row)
        throw new ApiError(503, "SETTINGS_UNAVAILABLE", "Initialize website settings before use.");
      precondition(resourceEtag("settings", row.version), ifMatch);
      const { administratorNotificationEmail, ...publicPatch } = data;
      const merged = parseInput(settingsSchema, {
        contactEmail: row.contactEmail, phone: row.phone, whatsappNumber: row.whatsappNumber,
        address: row.address, socialLinks: row.socialLinks ?? [],
        featuredPropertyCount: row.featuredPropertyCount, ...publicPatch,
      });
      const updated = await tx.siteSettings.update({
        where: { id: 1 },
        data: {
          ...merged,
          ...(administratorNotificationEmail !== undefined ? { administratorNotificationEmail } : {}),
          updatedById: actor.id,
          version: { increment: 1 },
        },
      });
      await tx.auditLog.create({ data: { actorId: actor.id, action: "SETTINGS_UPDATED", subjectType: "SETTINGS", subjectReference: "site-settings", summary: `Website settings updated: ${Object.keys(data).sort().join(", ")}.` } });
      return settingsProjection(updated);
    }, options);
  }

  async amenities(actor: CurrentUser, token: string, params: URLSearchParams) {
    const query = parseAmenityQuery(params);
    return this.db.$transaction(async (tx) => {
      await staff(tx, actor, token, this.clock, true);
      const where = query.isActive ? { isActive: query.isActive === "true" } : {};
      const rows = await tx.amenity.findMany({ where, orderBy: [{ name: "asc" }, { id: "asc" }], take: query.pageSize, skip: (query.page - 1) * query.pageSize });
      return { data: rows.map(amenityProjection), pagination: pagination(query.page, query.pageSize, await tx.amenity.count({ where })) };
    }, options);
  }

  async createAmenity(actor: CurrentUser, token: string, input: unknown) {
    const data = parseInput(amenityCreate, input);
    try {
      return await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706004::bigint)`;
        await staff(tx, actor, token, this.clock, true);
        if (await tx.amenity.count({ where: { name: { equals: data.name, mode: "insensitive" } } }))
          throw new ApiError(409, "NAME_IN_USE", "An amenity with this name already exists.");
        const row = await tx.amenity.create({ data });
        await tx.auditLog.create({ data: { actorId: actor.id, action: "AMENITY_CREATED", subjectType: "AMENITY", subjectReference: row.id, summary: "Amenity created." } });
        return amenityProjection(row);
      }, options);
    } catch (error) {
      return nameConflict(error);
    }
  }

  async amenityDeletionPreview(actor: CurrentUser, token: string, inputId: unknown) {
    const id = parseId(inputId);
    return this.db.$transaction(async (tx) => {
      await staff(tx, actor, token, this.clock, true);
      const row = await tx.amenity.findUnique({ where: { id } });
      if (!row)
        throw missing();
      const associations = await tx.propertyAmenity.findMany({
        where: { amenityId: id }, select: { property: { select: { status: true } } }
      });
      return { ...amenityProjection(row), propertyCount: associations.length, publishedCount: publishedCount(associations) };
    }, options);
  }

  async updateAmenity(actor: CurrentUser, token: string, inputId: unknown, input: unknown, ifMatch?: string) {
    const id = parseId(inputId), data = parseInput(amenityPatch, input);
    try {
      return await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706004::bigint)`;
        await staff(tx, actor, token, this.clock, true);
        const associations = await lockedAmenityAssociations(tx, id);
        const row = await tx.amenity.findUnique({ where: { id } });
        if (!row)
          throw missing();
        precondition(amenityProjection(row).etag, ifMatch);
        if (data.name && await tx.amenity.count({ where: { id: { not: id }, name: { equals: data.name, mode: "insensitive" } } }))
          throw new ApiError(409, "NAME_IN_USE", "An amenity with this name already exists.");
        const updated = await tx.amenity.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
        if ((data.name !== undefined && data.name !== row.name || data.iconKey !== undefined && data.iconKey !== row.iconKey) && associations.length)
          await tx.property.updateMany({ where: { id: { in: associations.map(item => item.propertyId) } }, data: { version: { increment: 1 } } });
        await tx.auditLog.create({ data: { actorId: actor.id, action: "AMENITY_UPDATED", subjectType: "AMENITY", subjectReference: id, summary: `Amenity updated: ${Object.keys(data).sort().join(", ")}.` } });
        return amenityProjection(updated);
      }, options);
    } catch (error) {
      return nameConflict(error);
    }
  }

  async deleteAmenity(actor: CurrentUser, token: string, inputId: unknown, input: unknown, ifMatch?: string) {
    const id = parseId(inputId), expected = parseInput(amenityDeletion, input);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706004::bigint)`;
      await staff(tx, actor, token, this.clock, true);
      const associations = await lockedAmenityAssociations(tx, id);
      const row = await tx.amenity.findUnique({ where: { id } });
      if (!row)
        throw missing();
      precondition(amenityProjection(row).etag, ifMatch);
      const counts = { propertyCount: associations.length, publishedCount: publishedCount(associations) };
      if (counts.propertyCount !== expected.propertyCount || counts.publishedCount !== expected.publishedCount)
        throw new ApiError(409, "AMENITY_ASSOCIATIONS_CHANGED", "Affected property counts changed. Review the latest counts before deleting.");
      await tx.propertyAmenity.deleteMany({ where: { amenityId: id } });
      if (associations.length)
        await tx.property.updateMany({ where: { id: { in: associations.map(item => item.propertyId) } }, data: { version: { increment: 1 } } });
      await tx.auditLog.create({ data: {
        actorId: actor.id, action: "AMENITY_DELETED", subjectType: "AMENITY", subjectReference: id,
        summary: `Amenity permanently deleted; removed from ${counts.propertyCount} properties, including ${counts.publishedCount} published listings.`
      } });
      await tx.amenity.delete({ where: { id } });
      return { id, ...counts };
    }, options);
  }

  async auditLogs(actor: CurrentUser, token: string, params: URLSearchParams) {
    const query = parseAuditQuery(params);
    return this.db.$transaction(async (tx) => {
      await staff(tx, actor, token, this.clock, true);
      const where: Prisma.AuditLogWhereInput = {
        actorId: query.actorId, action: query.action, subjectType: query.subjectType, subjectReference: query.subjectReference,
        createdAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lt: new Date(query.to) } : {}) }
      };
      const rows = await tx.auditLog.findMany({
        where, select: { id: true, actorId: true, action: true, subjectType: true, subjectReference: true, summary: true, createdAt: true },
        orderBy: [{ createdAt: query.sort === "created_asc" ? "asc" : "desc" }, { id: query.sort === "created_asc" ? "asc" : "desc" }], take: query.pageSize, skip: (query.page - 1) * query.pageSize
      });
      return { data: rows, pagination: pagination(query.page, query.pageSize, await tx.auditLog.count({ where })) };
    }, options);
  }
}
