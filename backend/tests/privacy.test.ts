import "dotenv/config";
import { useOrdinaryAdministratorSessions } from "./test-environment.js";
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir, mkdtemp, unlink, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { prisma, createDatabaseClient } from "../src/db/prisma.js";
import type { Prisma } from "../src/generated/prisma/client.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";
import { AuthService, hashToken, publicUser } from "../src/auth/service.js";
import { InquiryPrivacyService, privacyRecordSchema } from "../src/inquiries/privacy.js";
import { InquiryService } from "../src/inquiries/service.js";
import { inquiryEtag } from "../src/inquiries/persistence.js";
import { privacyDue } from "../src/inquiries/validation.js";
import { runRetentionBatches } from "../src/inquiries/retention.js";
import { MaintenanceService } from "../src/maintenance/service.js";
import { createApp } from "../src/app.js";
import { createRateLimiter } from "../src/auth/middleware.js";
import { ApiError } from "../src/http/errors.js";

const schema = `restore_privacy_test_${randomBytes(8).toString("hex")}`, key = randomBytes(32).toString("hex"), origin = "https://prime-haven.test";
let db: ReturnType<typeof createDatabaseClient>, privacy: InquiryPrivacyService, inquiries: InquiryService, maintenance: MaintenanceService, server: Server, api: string, databaseUrl: string, created = false;
let now = new Date("2026-11-29T12:00:00.000Z"), admin: Awaited<ReturnType<typeof account>>, admin2: typeof admin, agent: typeof admin, propertyId: string;
const denied = (status: number) => (error: unknown) => error instanceof ApiError && error.status === status;
const restoreTestEnvironment = useOrdinaryAdministratorSessions();
const execute = promisify(execFile);
const args = (value: typeof admin) => [value.user, value.token] as const;
let sends = 0, sendBehavior: () => Promise<void> = async () => {};
let cleanupBehavior: (limit: number) => Promise<{ examined: number; deleted: number; failed: number }> = async () => ({ examined: 0, deleted: 0, failed: 0 });
let retentionBatchResult = { examined: 0, anonymized: 0, missing: 0 }, retentionBatchCalls = 0;
let retentionFailure = false;
async function account(role: "AGENT" | "ADMINISTRATOR") {
  const user = await db.user.create({ data: { role, name: "Fictional staff", email: `${randomUUID()}@example.test`, phone: "+2348000000001", passwordHash: "$2b$12$" + "a".repeat(53), passwordActivatedAt: now } });
  const token = randomBytes(32).toString("base64url");
  await db.session.create({ data: { userId: user.id, tokenHash: hashToken(token), createdAt: now, lastActivityAt: now, idleExpiresAt: new Date(now.getTime() + 43200000), absoluteExpiresAt: new Date(now.getTime() + 604800000) } });
  return { user: publicUser(user), token };
}
async function fixture(patch: Partial<Prisma.InquiryUncheckedCreateInput> = {}, children = true) {
  const row = await db.inquiry.create({ data: { propertyId, propertyTitleSnapshot: "Visitor Name home", propertySlugSnapshot: "visitor-name-home", propertyReferenceSnapshot: "PH-000001", name: "Visitor Name", phone: "+2348012345678", email: "visitor@example.test", message: "Personal visitor message for erasure testing", inquiryType: "VIEWING_REQUEST", status: "VIEWING_SCHEDULED", preferredViewingDate: new Date("2024-10-01"), preferredViewingTimeSlot: "Call Visitor Name privately", consentAcceptedAt: new Date("2024-09-01T00:00:00Z"), createdAt: new Date("2024-09-01T00:00:00Z"), ...patch } });
  if (children) {
    await db.inquiryNote.create({ data: { inquiryId: row.id, authorId: agent.user.id, body: "Private Visitor Name medical circumstances" } });
    await db.inquiryNotification.createMany({ data: [
      { inquiryId: row.id, recipientKind: "VISITOR", status: "SENDING", sendToken: randomUUID(), startedAt: now },
      { inquiryId: row.id, recipientKind: "ADMINISTRATOR", status: "SENT", sentAt: now, startedAt: now },
      { inquiryId: row.id, recipientKind: "OWNING_AGENT", status: "FAILED", lastErrorCode: "DELIVERY_FAILED", startedAt: now },
    ] });
    await db.auditLog.create({ data: { inquiryId: row.id, propertyId, actorId: agent.user.id, action: "INQUIRY_NOTE_ADDED", subjectType: "INQUIRY", subjectReference: "visitor@example.test", summary: "Legacy private Visitor Name +2348012345678 message" } });
  }
  return row;
}
const body = (reference: string) => JSON.stringify({ verification: { confirmed: true, reference } });
const request = (id: string, actor?: typeof admin, options: RequestInit = {}) => fetch(api + `/admin/inquiries/${id}`, { method: "DELETE", ...options, headers: { "X-BFF-Key": key, Origin: origin, "X-Prime-Haven-CSRF": "1", "Content-Type": "application/json", ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}), ...options.headers } });
before(async () => {
  const url = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  assert.match(schema, /^restore_privacy_test_[a-f0-9]{16}$/); await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); created = true;
  url.searchParams.set("schema", schema); databaseUrl = url.toString(); db = createDatabaseClient(databaseUrl);
  for (const migration of (await readdir("prisma/migrations")).filter(name => /^\d/.test(name)).sort()) for (const sql of (await readFile(`prisma/migrations/${migration}/migration.sql`, "utf8")).split(";").filter(value => value.trim())) await db.$executeRawUnsafe(sql);
  admin = await account("ADMINISTRATOR"); admin2 = await account("ADMINISTRATOR"); agent = await account("AGENT");
  propertyId = (await db.property.create({ data: { ownerId: agent.user.id, reference: "PH-000001" } })).id;
  privacy = new InquiryPrivacyService(db, () => now);
  inquiries = new InquiryService(db, key, { sendInquiry: async () => { sends++; await sendBehavior(); } }, () => now);
  maintenance = new MaintenanceService(db, { cleanup: async (limit = 25) => cleanupBehavior(limit) }, {
    runBatch: async (limit, beforeCandidate) => {
      assert.equal(limit, 100);
      retentionBatchCalls++;
      await beforeCandidate?.();
      if (retentionFailure) throw new Error("Sensitive database failure details");
      return retentionBatchResult;
    },
  });
  const auth = new AuthService(db, () => now);
  server = createServer(createApp({ appOrigin: origin, bffSharedSecret: key }, auth, undefined, undefined, undefined, inquiries,
    undefined, undefined, createRateLimiter(db, key), maintenance));
  server.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert(address && typeof address !== "string"); api = `http://127.0.0.1:${address.port}/api/v1`;
}, { timeout: 60000 });
after(async () => {
  try {
    await inquiries?.notifications.waitForDeliveries();
    if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
    await db?.$disconnect();
    if (created && /^restore_privacy_test_[a-f0-9]{16}$/.test(schema)) await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await prisma.$disconnect();
  } finally {
    restoreTestEnvironment();
  }
});

test("retention uses the exact UTC 24-calendar-month boundary, including leap-day clamping", async () => {
  const due = await fixture({ createdAt: new Date("2024-11-29T12:00:00.000Z") }, false), newer = await fixture({ createdAt: new Date("2024-11-29T12:00:00.001Z") }, false);
  assert(!privacyDue(newer, now)); assert(privacyDue(due, now));
  const candidates = await privacy.candidates(); assert(candidates.some(row => row.id === due.id)); assert(!candidates.some(row => row.id === newer.id));
  await privacy.runBatch(); assert((await db.inquiry.findUniqueOrThrow({ where: { id: due.id } })).anonymizedAt); assert.equal((await db.inquiry.findUniqueOrThrow({ where: { id: newer.id } })).anonymizedAt, null);
  const leap = await fixture({ createdAt: new Date("2024-02-29T12:00:00.000Z") }, false);
  const before = new InquiryPrivacyService(db, () => new Date("2026-02-28T11:59:59.999Z")); assert(!(await before.candidates()).some(row => row.id === leap.id));
  const exact = new InquiryPrivacyService(db, () => new Date("2026-02-28T12:00:00.000Z")); assert((await exact.candidates()).some(row => row.id === leap.id)); await exact.runBatch();
});

test("anonymisation removes all identifying text and claims while retaining business context and staff authorship", async () => {
  const row = await fixture(); const proof = await privacy.authorizeDeletion(admin.user.id, row.id, inquiryEtag(row));
  const hash = hashToken(proof.reference); assert(await db.inquiryDeletionVerification.findUnique({ where: { referenceHash: hash } }));
  await privacy.runBatch();
  const result = await db.inquiry.findUniqueOrThrow({ where: { id: row.id }, include: { notes: true, notifications: true, auditEvents: true } });
  for (const field of ["name", "phone", "email", "message", "preferredViewingTimeSlot", "propertyTitleSnapshot", "propertySlugSnapshot"] as const) assert.equal(result[field], null);
  assert.equal(result.propertyReferenceSnapshot, "PH-000001"); assert.equal(result.propertyId, propertyId); assert.equal(result.status, row.status); assert.equal(result.inquiryType, row.inquiryType); assert.deepEqual(result.createdAt, row.createdAt); assert.deepEqual(result.preferredViewingDate, row.preferredViewingDate);
  assert.equal(result.notes[0]!.body, null); assert.equal(result.notes[0]!.authorId, agent.user.id);
  assert(result.notifications.every(slot => !slot.sendToken && !slot.startedAt && !slot.lastErrorCode && ["SENT", "CANCELLED"].includes(slot.status)));
  assert(!JSON.stringify(result).match(/Visitor Name|visitor@example|2348012345678|Personal visitor|medical circumstances/));
  assert.equal(await db.inquiryDeletionVerification.count({ where: { inquiryId: row.id } }), 0);
  const projection = await inquiries.read(...args(admin), row.id); assert.equal(projection.name, null); assert.equal(projection.propertySnapshot, null);
  await assert.rejects(inquiries.addNote(...args(agent), row.id, { body: "Attempt to restore private text" }), denied(409));
  for (const slot of result.notifications) await assert.rejects(inquiries.notifications.retry(...args(admin), row.id, slot.id, { acknowledgePossibleDuplicate: true }), denied(409));
});

test("repeated and concurrent retention is idempotent and clears late identifying children", async () => {
  const row = await fixture();
  await Promise.all([privacy.runBatch(), privacy.runBatch()]);
  const first = await db.inquiry.findUniqueOrThrow({ where: { id: row.id } }); assert(first.anonymizedAt);
  await privacy.runBatch(); const second = await db.inquiry.findUniqueOrThrow({ where: { id: row.id } }); assert.equal(second.version, first.version); assert.deepEqual(second.anonymizedAt, first.anonymizedAt);
  await db.inquiryNote.create({ data: { inquiryId: row.id, authorId: agent.user.id, body: "Late restored Visitor Name" } });
  await privacy.runBatch(); assert.equal(await db.inquiryNote.count({ where: { inquiryId: row.id, body: { not: null } } }), 0);
  assert.equal(await db.auditLog.count({ where: { action: "INQUIRY_ANONYMIZED", subjectReference: row.id } }), 1);
});

test("retention interruptions roll back the complete inquiry and safely resume after correction", async () => {
  const row = await fixture({ version: 2147483647 });
  await assert.rejects(privacy.runBatch());
  const failed = await db.inquiry.findUniqueOrThrow({ where: { id: row.id }, include: { notes: true, notifications: true } }); assert.equal(failed.name, row.name); assert(failed.notes[0]!.body); assert.equal(failed.notifications.find(slot => slot.recipientKind === "VISITOR")!.status, "SENDING");
  assert.equal(await db.auditLog.count({ where: { action: "INQUIRY_ANONYMIZED", subjectReference: row.id } }), 0);
  await db.inquiry.update({ where: { id: row.id }, data: { version: 1 } }); await privacy.runBatch(); assert((await db.inquiry.findUniqueOrThrow({ where: { id: row.id } })).anonymizedAt);
});

test("HTTP verified deletion rejects missing roles, checkbox-only proof, unexpected identity fields and missing/stale preconditions", async () => {
  const row = await fixture({ createdAt: now });
  const reference = randomBytes(32).toString("base64url"), options = { headers: { "If-Match": inquiryEtag(row) }, body: body(reference) };
  assert.equal((await request(row.id, undefined, options)).status, 401); assert.equal((await request(row.id, agent, options)).status, 403);
  assert.equal((await request(row.id, admin, options)).status, 422);
  assert.equal((await request(row.id, admin, { body: body(reference) })).status, 428);
  assert.equal((await request(row.id, admin, { ...options, body: JSON.stringify({ verification: { confirmed: true, reference, identityDocument: "not-permitted" } }) })).status, 400);
  assert.equal((await request(row.id, admin, { ...options, body: JSON.stringify({ verification: { confirmed: false, reference } }) })).status, 422);
  const proof = await privacy.authorizeDeletion(admin.user.id, row.id, inquiryEtag(row));
  await db.inquiry.update({ where: { id: row.id }, data: { version: { increment: 1 } } });
  assert.equal((await request(row.id, admin, { ...options, body: body(proof.reference) })).status, 412);
  const current = await db.inquiry.findUniqueOrThrow({ where: { id: row.id } }); assert.equal((await request(row.id, admin, { headers: { "If-Match": inquiryEtag(current) }, body: body(proof.reference) })).status, 422);
});

test("verification references are hashed, administrator/inquiry bound, expiring and single-use under concurrency", async () => {
  const row = await fixture({ createdAt: now }), other = await fixture({ createdAt: now });
  const proof = await privacy.authorizeDeletion(admin.user.id, row.id, inquiryEtag(row));
  const stored = await db.inquiryDeletionVerification.findUniqueOrThrow({ where: { referenceHash: hashToken(proof.reference) } }); assert(!JSON.stringify(stored).includes(proof.reference));
  await assert.rejects(privacy.authorizeDeletion(agent.user.id, row.id, inquiryEtag(row)), denied(403));
  await assert.rejects(privacy.deleteVerified(...args(admin2), row.id, JSON.parse(body(proof.reference)), inquiryEtag(row)), denied(422));
  await assert.rejects(privacy.deleteVerified(...args(admin), other.id, JSON.parse(body(proof.reference)), inquiryEtag(other)), denied(422));
  await db.inquiryDeletionVerification.update({ where: { referenceHash: stored.referenceHash }, data: { createdAt: new Date(now.getTime() - 3600000), expiresAt: now } });
  await assert.rejects(privacy.deleteVerified(...args(admin), row.id, JSON.parse(body(proof.reference)), inquiryEtag(row)), denied(422));
  const replacement = await privacy.authorizeDeletion(admin.user.id, row.id, inquiryEtag(row));
  const results = await Promise.all([request(row.id, admin, { headers: { "If-Match": inquiryEtag(row) }, body: body(replacement.reference) }), request(row.id, admin, { headers: { "If-Match": inquiryEtag(row) }, body: body(replacement.reference) })]);
  assert.deepEqual(results.map(result => result.status).sort(), [204, 404]);
  assert.equal(await db.inquiry.findUnique({ where: { id: row.id } }), null); assert.equal(await db.inquiryNote.count({ where: { inquiryId: row.id } }), 0); assert.equal(await db.inquiryNotification.count({ where: { inquiryId: row.id } }), 0); assert.equal(await db.inquiryDeletionVerification.count({ where: { inquiryId: row.id } }), 0);
  const history = await db.auditLog.findMany({ where: { subjectReference: row.id } }); assert(history.some(event => event.action === "INQUIRY_DELETED")); assert(history.every(event => event.inquiryId === null)); assert(!JSON.stringify(history).match(/Visitor Name|visitor@example|medical|2348012345678/)); assert(history.some(event => event.summary.includes("PH-000001")));
  assert.equal((await request(row.id, admin, { headers: { "If-Match": inquiryEtag(row) }, body: body(replacement.reference) })).status, 404);
});

test("cleanup racing an in-flight notification fences completion and deleted inquiries cannot be retried", async () => {
  const row = await fixture({ createdAt: now });
  await db.inquiryNotification.updateMany({ where: { inquiryId: row.id, recipientKind: "VISITOR" }, data: { status: "FAILED", sendToken: null, startedAt: null } });
  let started!: () => void, finish!: () => void;
  const began = new Promise<void>(resolve => { started = resolve; }), release = new Promise<void>(resolve => { finish = resolve; });
  sendBehavior = async () => { started(); await release; };
  const slot = await db.inquiryNotification.findUniqueOrThrow({ where: { inquiryId_recipientKind: { inquiryId: row.id, recipientKind: "VISITOR" } } });
  const retry = inquiries.notifications.retry(...args(admin), row.id, slot.id, {});
  await began;
  const proof = await privacy.authorizeDeletion(admin.user.id, row.id, inquiryEtag(row)); await privacy.deleteVerified(...args(admin), row.id, JSON.parse(body(proof.reference)), inquiryEtag(row));
  finish(); await retry; await inquiries.notifications.waitForDeliveries(); sendBehavior = async () => {};
  assert.equal(await db.inquiryNotification.count({ where: { inquiryId: row.id } }), 0); await assert.rejects(inquiries.notifications.retry(...args(admin), row.id, slot.id, {}), denied(404));
});

test("queued initial notifications on due inquiries are never sent, including before physical cleanup", async () => {
  const row = await fixture(), before = sends;
  const slots = await db.inquiryNotification.findMany({ where: { inquiryId: row.id } });
  await db.inquiryNotification.updateMany({ where: { inquiryId: row.id }, data: { status: "PENDING", sentAt: null, sendToken: null } });
  await inquiries.notifications.enqueueInitial(row.id, slots.map(slot => slot.id)); await inquiries.notifications.waitForDeliveries(); assert.equal(sends, before);
  await privacy.runBatch(); assert.equal(await db.inquiryNotification.count({ where: { inquiryId: row.id, status: { not: "CANCELLED" } } }), 0);
});

test("anonymisation at the boundary cancels an active send and stale completion cannot restore delivery state", async () => {
  const row = await fixture({ createdAt: new Date("2024-11-29T12:00:00.001Z") });
  await db.inquiryNotification.updateMany({ where: { inquiryId: row.id, recipientKind: "VISITOR" }, data: { status: "FAILED", sendToken: null, startedAt: null } });
  let started!: () => void, finish!: () => void, deliveryNow = now;
  const began = new Promise<void>(resolve => { started = resolve; }), release = new Promise<void>(resolve => { finish = resolve; });
  const service = new InquiryService(db, key, { sendInquiry: async () => { started(); await release; } }, () => deliveryNow);
  const slot = await db.inquiryNotification.findUniqueOrThrow({ where: { inquiryId_recipientKind: { inquiryId: row.id, recipientKind: "VISITOR" } } });
  const retry = service.notifications.retry(...args(admin), row.id, slot.id, {});
  await began;
  deliveryNow = new Date(now.getTime() + 2); await new InquiryPrivacyService(db, () => deliveryNow).runBatch();
  finish(); await retry; await service.notifications.waitForDeliveries();
  const notification = await db.inquiryNotification.findUniqueOrThrow({ where: { id: slot.id } }); assert.equal(notification.status, "CANCELLED"); assert.equal(notification.sendToken, null); assert.equal(notification.sentAt, null); assert.equal(notification.startedAt, null);
  await assert.rejects(service.notifications.retry(...args(admin), row.id, slot.id, {}), denied(409));
});

test("daily retention work is capped at ten 100-record batches", async () => {
  let batches = 0, renewals = 0;
  const result = await runRetentionBatches({ runBatch: async (limit, beforeCandidate) => {
    assert.equal(limit, 100); await beforeCandidate?.(); batches++;
    return { examined: 100, anonymized: 4, missing: 0 };
  } }, async () => { renewals++; });
  assert.equal(batches, 10); assert.equal(renewals, 20); assert.deepEqual(result, { examined: 1000, anonymized: 40, missing: 0, budgetExceeded: false });
});

test("daily maintenance authenticates, bounds work, prevents overlap and recovers expired leases", async () => {
  const previous = process.env.CRON_SECRET, secret = randomBytes(32).toString("base64url");
  const endpoint = api.replace(/\/api\/v1$/, "") + "/maintenance/daily";
  let release!: () => void, started!: () => void, cleanupCalls = 0;
  const waiting = new Promise<void>(resolve => { release = resolve; }), starting = new Promise<void>(resolve => { started = resolve; });
  process.env.CRON_SECRET = secret;
  retentionBatchResult = { examined: 100, anonymized: 2, missing: 0 }; retentionBatchCalls = 0;
  cleanupBehavior = async limit => {
    assert.equal(limit, 10); cleanupCalls++;
    if (cleanupCalls === 1) { started(); await waiting; }
    return { examined: 10, deleted: 10, failed: 0 };
  };
  try {
    const expiredBucket = `test-${randomUUID()}`, activeBucket = `test-${randomUUID()}`;
    await db.$executeRaw`INSERT INTO "RateLimitCounter" ("bucketKey", "count", "expiresAt") VALUES
      (${expiredBucket}, 1, clock_timestamp() - INTERVAL '1 second'),
      (${activeBucket}, 1, clock_timestamp() + INTERVAL '1 hour')`;
    assert.equal((await fetch(endpoint)).status, 401);
    process.env.CRON_SECRET = key;
    assert.equal((await fetch(endpoint, { headers: { Authorization: `Bearer ${key}` } })).status, 503);
    process.env.CRON_SECRET = secret;
    const first = fetch(endpoint, { headers: { Authorization: `Bearer ${secret}` } });
    await starting;
    const overlapping = await fetch(endpoint, { headers: { Authorization: `Bearer ${secret}` } });
    assert.equal(overlapping.status, 202); assert.equal((await overlapping.json()).data.state, "already_running");
    release();
    const completed = await first;
    assert.equal(completed.status, 200); assert.equal(completed.headers.get("cache-control"), "no-store");
    const completion = await completed.json();
    assert.equal(completion.data.state, "completed"); assert.equal(completion.data.imageCleanup.examined, 10);
    assert.equal(completion.data.inquiryRetention.examined, 1000); assert.equal(retentionBatchCalls, 10); assert.equal(cleanupCalls, 1);
    assert.equal(completion.data.rateLimitCountersDeleted, 1);
    assert.equal(await db.rateLimitCounter.count({ where: { bucketKey: expiredBucket } }), 0);
    assert.equal(await db.rateLimitCounter.count({ where: { bucketKey: activeBucket } }), 1);

    await db.$executeRaw`INSERT INTO "MaintenanceLease" ("name", "ownerToken", "expiresAt")
      VALUES ('daily', ${randomUUID()}::uuid, clock_timestamp() - INTERVAL '1 second')
      ON CONFLICT ("name") DO UPDATE SET "ownerToken" = EXCLUDED."ownerToken", "expiresAt" = EXCLUDED."expiresAt"`;
    cleanupBehavior = async () => ({ examined: 0, deleted: 0, failed: 0 });
    retentionBatchResult = { examined: 0, anonymized: 0, missing: 0 };
    const recovered = await fetch(endpoint, { headers: { Authorization: `Bearer ${secret}` } });
    assert.equal(recovered.status, 200);
    assert.equal((await db.$queryRaw<{ count: bigint }[]>`SELECT count(*)::bigint AS count FROM "MaintenanceLease"`)[0]!.count, 0n);

    cleanupBehavior = async () => ({ examined: 1, deleted: 0, failed: 1 });
    const partial = await fetch(endpoint, { headers: { Authorization: `Bearer ${secret}` } });
    assert.equal(partial.status, 503); assert.equal((await partial.json()).data.state, "partial");
  } finally {
    release();
    cleanupBehavior = async () => ({ examined: 0, deleted: 0, failed: 0 });
    retentionBatchResult = { examined: 0, anonymized: 0, missing: 0 };
    if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous;
  }
});

test("privacy retention failure is isolated from image and rate-counter maintenance", async () => {
  const previous = process.env.CRON_SECRET, secret = randomBytes(32).toString("base64url");
  const endpoint = api.replace(/\/api\/v1$/, "") + "/maintenance/daily";
  const expiredBucket = `isolation-${randomUUID()}`;
  process.env.CRON_SECRET = secret;
  retentionFailure = true;
  retentionBatchResult = { examined: 0, anonymized: 0, missing: 0 };
  retentionBatchCalls = 0;
  cleanupBehavior = async () => ({ examined: 3, deleted: 3, failed: 0 });
  try {
    await db.$executeRaw`INSERT INTO "RateLimitCounter" ("bucketKey", "count", "expiresAt")
      VALUES (${expiredBucket}, 1, clock_timestamp() - INTERVAL '1 second')`;
    const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${secret}` } });
    assert.equal(response.status, 503);
    const result = await response.json();
    assert.equal(result.data.state, "partial");
    assert.deepEqual(result.data.failures, ["INQUIRY_RETENTION"]);
    assert.equal(result.data.imageCleanup.deleted, 3);
    assert.equal(result.data.rateLimitCountersDeleted, 1);
    assert.equal(await db.rateLimitCounter.count({ where: { bucketKey: expiredBucket } }), 0);
  } finally {
    retentionFailure = false;
    retentionBatchCalls = 0;
    cleanupBehavior = async () => ({ examined: 0, deleted: 0, failed: 0 });
    if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous;
  }
});

test("notification preflight compares normalized trusted recipients without leaking stale claims", async () => {
  await db.siteSettings.upsert({ where: { id: 1 }, create: { contactEmail: "AGENCY@EXAMPLE.TEST", phone: "+2348000000001", whatsappNumber: "+2348000000001", address: "Fictional agency" }, update: { contactEmail: "AGENCY@EXAMPLE.TEST" } });
  const row = await fixture({ createdAt: now }), before = sends;
  const slot = await db.inquiryNotification.findUniqueOrThrow({ where: { inquiryId_recipientKind: { inquiryId: row.id, recipientKind: "ADMINISTRATOR" } } });
  await db.inquiryNotification.update({ where: { id: slot.id }, data: { status: "FAILED", sentAt: null } });
  await inquiries.notifications.retry(...args(admin), row.id, slot.id, {}); await inquiries.notifications.waitForDeliveries();
  assert.equal(sends, before + 1); assert.equal((await db.inquiryNotification.findUniqueOrThrow({ where: { id: slot.id } })).status, "SENT");
});

test("protected privacy ledger export and isolated restore replay prevent removed data returning", async () => {
  const anonymousBackup = await fixture(); await privacy.runBatch();
  const row = await fixture({ createdAt: now }), backup = await db.inquiry.findUniqueOrThrow({ where: { id: row.id } });
  const proof = await privacy.authorizeDeletion(admin.user.id, row.id, inquiryEtag(row)); await privacy.deleteVerified(...args(admin), row.id, JSON.parse(body(proof.reference)), inquiryEtag(row));
  const directory = await mkdtemp(join(tmpdir(), "prime-haven-privacy-test-")), output = join(directory, "ledger.jsonl"), invalid = join(directory, "partial.jsonl");
  const env = { ...process.env, DATABASE_URL: databaseUrl, NODE_ENV: "development" };
  try {
    await execute(process.execPath, ["--import", "tsx", "scripts/privacy.ts", "export", "--output", output], { env });
    const ledger = await readFile(output, "utf8"); assert(!ledger.match(/Visitor Name|visitor@example|2348012345678|medical|referenceHash/));
    const records = ledger.trim().split("\n").slice(1, -1).map(line => privacyRecordSchema.parse(JSON.parse(line))); assert(records.some(record => record.inquiryId === row.id && record.action === "INQUIRY_DELETED"));
    await db.inquiry.create({ data: backup }); await db.inquiryNote.create({ data: { inquiryId: row.id, authorId: agent.user.id, body: "Restored Visitor Name" } });
    await db.inquiryNotification.create({ data: { inquiryId: row.id, recipientKind: "VISITOR" } });
    await db.inquiry.update({ where: { id: anonymousBackup.id }, data: anonymousBackup });
    await db.inquiryNote.updateMany({ where: { inquiryId: anonymousBackup.id }, data: { body: "Restored anonymous Visitor Name" } });
    await writeFile(invalid, ledger.trim().split("\n").slice(0, -1).join("\n"));
    await assert.rejects(execute(process.execPath, ["--import", "tsx", "scripts/privacy.ts", "restore", "--ledger", invalid, "--isolated-restore", "--execute"], { env })); assert(await db.inquiry.findUnique({ where: { id: row.id } }));
    const dry = await execute(process.execPath, ["--import", "tsx", "scripts/privacy.ts", "restore", "--ledger", output, "--isolated-restore"], { env }); assert.match(dry.stdout, /"executed":false/); assert(await db.inquiry.findUnique({ where: { id: row.id } }));
    await execute(process.execPath, ["--import", "tsx", "scripts/privacy.ts", "restore", "--ledger", output, "--isolated-restore", "--execute"], { env });
    assert.equal(await db.inquiry.findUnique({ where: { id: row.id } }), null); assert.equal(await db.inquiryNote.count({ where: { inquiryId: row.id } }), 0);
    const reconciled = await db.inquiry.findUniqueOrThrow({ where: { id: anonymousBackup.id } }); assert(reconciled.anonymizedAt); assert.equal(reconciled.name, null); assert.equal(reconciled.message, null); assert.equal(reconciled.propertyReferenceSnapshot, anonymousBackup.propertyReferenceSnapshot); assert.equal(reconciled.status, anonymousBackup.status);
    assert.equal(await db.inquiryNote.count({ where: { inquiryId: anonymousBackup.id, body: { not: null } } }), 0);
    await execute(process.execPath, ["--import", "tsx", "scripts/privacy.ts", "restore", "--ledger", output, "--isolated-restore", "--execute"], { env });
    const page = await privacy.records(undefined, 1); assert.equal(page.data.length, 1); assert(page.next); assert.equal((await privacy.records(page.next, 1)).data.length, 1);
  } finally { for (const path of [output, invalid]) await unlink(path).catch(() => {}); await rmdir(directory); }
});
