import "dotenv/config";
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { prisma, createDatabaseClient } from "../src/db/prisma.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";
import { AuthService, hashToken, publicUser } from "../src/auth/service.js";
import { EmailDeliveryError } from "../src/auth/email.js";
import { createApp } from "../src/app.js";
import { createRateLimiter } from "../src/auth/middleware.js";
import { InquiryService } from "../src/inquiries/service.js";
import { parseSubmission, phone, privacyDue } from "../src/inquiries/validation.js";
import { lockInquiry } from "../src/inquiries/persistence.js";
import { type InquiryEmail, ResendInquiryMailer } from "../src/inquiries/email.js";
import { ApiError } from "../src/http/errors.js";
import { useOrdinaryAdministratorSessions } from "./test-environment.js";

const schema = `inquiry_test_${randomBytes(8).toString("hex")}`, key = randomBytes(32).toString("hex"), origin = "https://prime-haven.test";
let db: ReturnType<typeof createDatabaseClient>, service: InquiryService, server: Server, api: string;
let now = Date.now(), created = false, propertyId: string, persistenceChecks = 0;
let admin: { user: ReturnType<typeof publicUser>; token: string }, agent: typeof admin, other: typeof admin;
const delivered: InquiryEmail[] = [];
let sendBehavior: (mail: InquiryEmail) => Promise<void> = async () => {};
const denied = (status: number) => (error: unknown) => error instanceof ApiError && error.status === status;
const restoreTestEnvironment = useOrdinaryAdministratorSessions();
async function account(role: "AGENT" | "ADMINISTRATOR", email: string) {
  const user = await db.user.create({ data: { role, name: "Fictional staff", email, phone: "+2348000000001", passwordHash: "$2b$12$" + "a".repeat(53), passwordActivatedAt: new Date(now) } });
  const token = randomBytes(32).toString("base64url");
  await db.session.create({ data: { userId: user.id, tokenHash: hashToken(token), createdAt: new Date(now), lastActivityAt: new Date(now),
    idleExpiresAt: new Date(now + 43200000), absoluteExpiresAt: new Date(now + 604800000) } });
  return { user: publicUser(user), token };
}
const input = (message = `Fictional inquiry ${randomUUID()}`) => ({ name: "Fictional visitor", phone: "08012345678", email: "VISITOR@example.test", message, inquiryType: "GENERAL", consent: true, website: "" });
const actor = (value: typeof admin) => [value.user, value.token] as const;
const request = (path: string, options: RequestInit = {}) => fetch(api + path, { ...options, headers: { "X-BFF-Key": key, Origin: origin, "X-Prime-Haven-CSRF": "1", "Content-Type": "application/json", ...options.headers } });
async function waitForSendStart(started: Promise<void>, operation: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Notification delivery did not start within 10 seconds.")), 10_000);
  });
  const completedWithoutSend = operation.then(() => {
    throw new Error("Notification operation finished without starting delivery.");
  });

  try {
    await Promise.race([started, completedWithoutSend, deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
before(async () => {
  const url = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  assert.match(schema, /^inquiry_test_[0-9a-f]{16}$/); await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); created = true;
  url.searchParams.set("schema", schema); db = createDatabaseClient(url.toString());
  for (const migration of (await readdir("prisma/migrations")).filter(name => /^\d/.test(name)).sort()) {
    const sql = await readFile(`prisma/migrations/${migration}/migration.sql`, "utf8");
    for (const statement of sql.split(";").filter(value => value.trim() && !/^\s*--[^\n]*(\n\s*--[^\n]*)*\s*$/.test(value))) await db.$executeRawUnsafe(statement);
  }
  admin = await account("ADMINISTRATOR", "inquiry-admin@example.test"); agent = await account("AGENT", "inquiry-agent@example.test"); other = await account("AGENT", "inquiry-other@example.test");
  propertyId = (await db.property.create({ data: { ownerId: agent.user.id, status: "PUBLISHED", title: "Fictional inquiry test property", description: "A fictional property used to verify local inquiry ownership and delivery workflows.",
    slug: "fictional-inquiry-property", publishedAt: new Date(now), purpose: "FOR_SALE", propertyType: "HOUSE", priceNaira: 1000000n,
    state: "Lagos", city: "Ikeja", neighbourhood: "Test area", exactAddress: "Private fictional address", bedrooms: 3, bathrooms: 2, toilets: 2, parkingSpaces: 1, furnishing: "UNFURNISHED" } })).id;
  await db.siteSettings.create({ data: { contactEmail: "hello@primehaven.example", administratorNotificationEmail: "notifications@primehaven.ng", phone: "+2348000000002", whatsappNumber: "+2348000000002", address: "Fictional agency" } });
  service = new InquiryService(db, key, { sendInquiry: async mail => {
    const row = await db.inquiry.findUniqueOrThrow({ where: { id: mail.inquiry.id }, include: { notifications: true } });
    assert(row.notifications.length >= 2); assert(row.notifications.some(slot => slot.recipientKind === mail.recipientKind && slot.status === "SENDING"));
    persistenceChecks++; delivered.push(mail); await sendBehavior(mail);
  } }, () => new Date(now));
  server = createServer(createApp({ appOrigin: origin, bffSharedSecret: key }, new AuthService(db, () => new Date(now)), undefined, undefined, undefined, service,
    undefined, undefined, createRateLimiter(db, key)));
  server.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert(address && typeof address !== "string");
  api = `http://127.0.0.1:${address.port}/api/v1`;
}, { timeout: 60000 });
after(async () => {
  try {
    await service?.notifications.waitForDeliveries();
    if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
    await db?.$disconnect();
    if (created && /^inquiry_test_[a-f0-9]{16}$/.test(schema)) await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await prisma.$disconnect();
  } finally {
    restoreTestEnvironment();
  }
});

test("inquiry validation normalizes contacts and enforces consent, honeypot, fields and Lagos viewing dates", async () => {
  assert.equal(phone.parse("0801 234 5678"), "+2348012345678"); assert.equal(phone.parse("+44 (20) 1234-5678"), "+442012345678");
  assert.equal(phone.parse("002348012345678"), "+2348012345678");
  const date = new Date("2026-11-29T23:30:00Z"), today = "2026-11-30", tomorrow = "2026-12-01";
  assert.equal(parseSubmission(input(), date).email, "visitor@example.test");
  for (const patch of [{ email: undefined }, { email: "invalid" }, { phone: "1234" }, { consent: false }, { message: "short" }, { website: "spam" }, { status: "NEW" }, { recipient: "bad@example.test" }, { preferredViewingDate: tomorrow }])
    assert.throws(() => parseSubmission({ ...input(), ...patch }, date));
  for (const preferredViewingDate of [today, "2027-02-01", "2026-02-30"])
    assert.throws(() => parseSubmission({ ...input(), propertyId, inquiryType: "VIEWING_REQUEST", preferredViewingDate, preferredViewingTimeSlot: "Afternoon" }, date), denied(422));
  assert.equal(parseSubmission({ ...input(), propertyId, inquiryType: "VIEWING_REQUEST", preferredViewingDate: tomorrow, preferredViewingTimeSlot: "Afternoon" }, date).inquiryType, "VIEWING_REQUEST");
  assert(privacyDue({ createdAt: new Date("2024-02-29T12:00:00Z"), anonymizedAt: null }, new Date("2026-02-28T12:00:00Z")));
  const requestedDate = new Date(now + 3600000 + 86400000).toISOString().slice(0, 10);
  const viewing = await service.submit({ ...input(), propertyId, inquiryType: "VIEWING_REQUEST", preferredViewingDate: requestedDate, preferredViewingTimeSlot: "Afternoon preference" });
  await service.notifications.waitForDeliveries();
  const stored = await db.inquiry.findUniqueOrThrow({ where: { id: viewing.id } });
  assert.equal(stored.status, "NEW"); assert.equal(stored.inquiryType, "VIEWING_REQUEST");
  assert.equal(stored.preferredViewingDate!.toISOString().slice(0, 10), requestedDate);
  assert.equal(stored.preferredViewingTimeSlot, "Afternoon preference");
  assert.equal(stored.propertySlugSnapshot, "fictional-inquiry-property");
  assert.equal(await db.inquiryNotification.count({ where: { inquiryId: viewing.id } }), 3);
});
test("inquiries persist before all required deliveries and email failure never loses public success", async () => {
  const checks = persistenceChecks;
  const general = await service.submit(input()); await service.notifications.waitForDeliveries();
  assert.equal(general.status, "NEW"); assert.equal(persistenceChecks - checks, 2);
  assert(delivered.some(mail => mail.inquiry.id === general.id && mail.recipientKind === "ADMINISTRATOR" && mail.recipientEmail === "notifications@primehaven.ng"));
  assert(delivered.some(mail => mail.inquiry.id === general.id && mail.recipientKind === "VISITOR" && mail.recipientEmail === "visitor@example.test"));
  const slots = await db.inquiryNotification.findMany({ where: { inquiryId: general.id } }); assert.equal(slots.length, 2); assert(slots.every(slot => slot.status === "SENT"));
  const stored = await db.inquiry.findUniqueOrThrow({ where: { id: general.id } }); assert.equal(stored.phone, "+2348012345678"); assert.equal(stored.email, "visitor@example.test");
  sendBehavior = async () => { throw new Error("Mock outage with sensitive visitor content"); };
  const response = await request("/public/inquiries", { method: "POST", body: JSON.stringify({ ...input(), propertyId }) }); assert.equal(response.status, 201);
  const result = (await response.json()).data; assert.deepEqual(Object.keys(result).sort(), ["id", "message", "status"]);
  await service.notifications.waitForDeliveries();
  const failed = await db.inquiryNotification.findMany({ where: { inquiryId: result.id } }); assert.equal(failed.length, 3); assert(failed.every(slot => slot.status === "FAILED" && slot.lastErrorCode === "DELIVERY_FAILED"));
  const events = await db.auditLog.findMany({ where: { inquiryId: result.id } }); assert(events.length); assert(!JSON.stringify(events).includes("visitor@example.test"));
  sendBehavior = async () => {};
});
test("duplicate inquiries are globally serialized using normalized phone and message with a ten-minute window", async () => {
  const message = "  A fictional duplicate inquiry with whitespace  ";
  const results = await Promise.allSettled(Array.from({ length: 4 }, (_, i) => service.submit({ ...input(i % 2 ? message.toUpperCase() : message), phone: i % 2 ? "+2348012345678" : "08012345678", ...(i % 2 ? { propertyId } : {}) })));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1); assert(results.filter(result => result.status === "rejected").every(result => denied(409)(result.reason)));
  await service.notifications.waitForDeliveries();
  const guard = await db.inquiryDuplicateGuard.findFirstOrThrow(); assert.match(guard.senderHmac, /^[a-f0-9]{64}$/); assert(!JSON.stringify(guard).includes("8012345678"));
  now += 600001; await service.submit(input(message)); await service.notifications.waitForDeliveries();
});
test("property eligibility, honeypot, authentication and abuse controls are enforced at Express", async () => {
  await db.property.update({ where: { id: propertyId }, data: { status: "DRAFT" } });
  await assert.rejects(service.submit({ ...input(), propertyId }), denied(404));
  await db.property.update({ where: { id: propertyId }, data: { status: "PUBLISHED" } });
  await db.user.update({ where: { id: agent.user.id }, data: { accountStatus: "DEACTIVATED", deactivatedAt: new Date(now) } });
  await assert.rejects(service.submit({ ...input(), propertyId }), denied(404));
  await db.user.update({ where: { id: agent.user.id }, data: { accountStatus: "ACTIVE", deactivatedAt: null } });
  assert.equal((await request("/public/inquiries", { method: "POST", body: JSON.stringify({ ...input(), website: "spam" }) })).status, 422);
  assert.equal((await request("/agent/inquiries")).status, 401);
  assert.equal((await request("/admin/inquiries", { headers: { Authorization: `Bearer ${agent.token}` } })).status, 403);
  assert.equal((await fetch(api + "/public/inquiries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input()) })).status, 403);
  for (let i = 0; i < 31; i++) {
    const response = await request("/public/inquiries", { method: "POST", headers: { "X-Forwarded-For": `192.0.2.${i}` }, body: "{}" });
    if (i === 30) { assert.equal(response.status, 429); assert(response.headers.get("retry-after")); }
  }
});
test("current owners alone inspect inquiries and notes; filters follow reassignment without leaking delivery data", async () => {
  const inquiry = await service.submit({ ...input(), propertyId }); await service.notifications.waitForDeliveries();
  const session = await db.session.findUnique({ where: { tokenHash: hashToken(agent.token) } });
  assert(session); assert.equal(session.userId, agent.user.id); assert.equal(session.revokedAt, null);
  assert(session.idleExpiresAt > new Date(now)); assert(session.absoluteExpiresAt > new Date(now));
  const currentUser = await db.user.findUniqueOrThrow({ where: { id: agent.user.id } });
  assert.equal(currentUser.accountStatus, "ACTIVE"); assert(currentUser.passwordHash); assert(currentUser.passwordActivatedAt);
  const row = await service.read(...actor(agent), inquiry.id); assert.equal(row.propertySnapshot?.reference?.startsWith("PH-"), true);
  await assert.rejects(service.read(...actor(admin), "33333333-3333-4333-8333-333333333333"), denied(404));
  await assert.rejects(service.read(...actor(other), inquiry.id), denied(404));
  await service.addNote(...actor(agent), inquiry.id, { body: "Private fictional follow-up note" });
  await db.property.update({ where: { id: propertyId }, data: { ownerId: other.user.id } });
  await assert.rejects(service.read(...actor(agent), inquiry.id), denied(404)); await assert.rejects(service.addNote(...actor(agent), inquiry.id, { body: "Unauthorized former owner" }), denied(404));
  await assert.rejects(service.notes(...actor(agent), inquiry.id, new URLSearchParams()), denied(404));
  assert.equal((await service.notes(...actor(other), inquiry.id, new URLSearchParams())).data.length, 1);
  assert((await service.list(...actor(other), new URLSearchParams({ propertyId }))).data.some(item => item.id === inquiry.id));
  await assert.rejects(service.list(...actor(agent), new URLSearchParams({ propertyId })), denied(404));
  const filtered = await service.list(...actor(admin), new URLSearchParams({ agentId: other.user.id, inquiryType: "GENERAL", pageSize: "1", status: "NEW", sort: "created_asc", from: new Date(now - 86400000).toISOString(), to: new Date(now + 86400000).toISOString() }), true);
  assert.equal(filtered.data.length, 1); assert(filtered.pagination.total >= 1);
  assert(!JSON.stringify(row).includes("sendToken")); assert(!JSON.stringify(row).includes("recipientEmail"));
  await assert.rejects(service.list(...actor(agent), new URLSearchParams({ agentId: other.user.id })), denied(400));
  await db.property.update({ where: { id: propertyId }, data: { ownerId: agent.user.id } });
});
test("inquiry status transitions require agreement, reopen to Contacted and reject competing stale writes", async () => {
  const created = await service.submit({ ...input(), propertyId }); await service.notifications.waitForDeliveries();
  let row = await service.read(...actor(agent), created.id);
  await assert.rejects(service.status(...actor(agent), row.id, { status: "CONTACTED" }), denied(428));
  await assert.rejects(service.status(...actor(agent), row.id, { status: "VIEWING_SCHEDULED" }, row.etag), denied(409));
  const results = await Promise.allSettled(["CONTACTED", "CLOSED"].map(status => service.status(...actor(agent), row.id, { status }, row.etag)));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1); assert(results.some(result => result.status === "rejected" && denied(412)(result.reason)));
  row = await service.read(...actor(agent), row.id);
  if (row.status !== "CLOSED") row = await service.status(...actor(agent), row.id, { status: "CLOSED" }, row.etag);
  await assert.rejects(service.status(...actor(agent), row.id, { status: "VIEWING_SCHEDULED", viewingAgreed: true }, row.etag), denied(409));
  row = await service.status(...actor(agent), row.id, { status: "CONTACTED" }, row.etag);
  row = await service.status(...actor(agent), row.id, { status: "VIEWING_SCHEDULED", viewingAgreed: true }, row.etag); assert.equal(row.status, "VIEWING_SCHEDULED");
  await assert.rejects(service.status(...actor(agent), row.id, { status: "NEW" }, row.etag), denied(409));
  const sent = delivered.length; await service.status(...actor(agent), row.id, { status: "CLOSED" }, row.etag); assert.equal(delivered.length, sent);
});
test("administrator retries use the current recipient and simultaneous requests cannot send twice", async () => {
  sendBehavior = async () => { throw new Error("Mock failure"); };
  const inquiry = await service.submit({ ...input(), propertyId }); await service.notifications.waitForDeliveries();
  const slot = await db.inquiryNotification.findFirstOrThrow({ where: { inquiryId: inquiry.id, recipientKind: "OWNING_AGENT" } });
  await assert.rejects(service.notifications.retry(...actor(agent), inquiry.id, slot.id, {}), denied(403));
  await db.property.update({ where: { id: propertyId }, data: { ownerId: other.user.id } });
  let release!: () => void, started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; }), sending = new Promise<void>(resolve => { started = resolve; });
  sendBehavior = async () => { started(); await waiting; };
  const requests = Promise.allSettled([1, 2].map(() => service.notifications.retry(...actor(admin), inquiry.id, slot.id, {})));
  try {
    await waitForSendStart(sending, requests);
    assert.equal(delivered.at(-1)!.recipientEmail, other.user.email);
    assert(!JSON.stringify(await service.notifications.list(...actor(admin), inquiry.id)).includes("sendToken"));
    release();
    const results = await requests;
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1); assert(results.some(result => result.status === "rejected" && denied(409)(result.reason)));
  } finally { release(); await Promise.all([requests, service.notifications.waitForDeliveries()]); sendBehavior = async () => {}; }
  assert.equal((await db.inquiryNotification.findUniqueOrThrow({ where: { id: slot.id } })).status, "SENT");
  await assert.rejects(service.notifications.retry(...actor(admin), inquiry.id, slot.id, {}), denied(409));
  await db.property.update({ where: { id: propertyId }, data: { ownerId: agent.user.id } });
});
test("uncertain and interrupted sends require acknowledgement and fence stale completion", async () => {
  sendBehavior = async () => { throw new EmailDeliveryError(true); };
  const inquiry = await service.submit(input()); await service.notifications.waitForDeliveries();
  const slot = await db.inquiryNotification.findFirstOrThrow({ where: { inquiryId: inquiry.id, recipientKind: "VISITOR" } }); assert.equal(slot.status, "UNKNOWN");
  await assert.rejects(service.notifications.retry(...actor(admin), inquiry.id, slot.id, {}), denied(422));
  let release!: () => void, started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; }), sending = new Promise<void>(resolve => { started = resolve; });
  sendBehavior = async () => { started(); await waiting; };
  const retry = service.notifications.retry(...actor(admin), inquiry.id, slot.id, { acknowledgePossibleDuplicate: true });
  try {
    await waitForSendStart(sending, retry);
    now += 120001;
    const recovered = await service.notifications.list(...actor(admin), inquiry.id); assert.equal(recovered.find(item => item.id === slot.id)!.status, "UNKNOWN");
  } finally { release(); await Promise.all([retry, service.notifications.waitForDeliveries()]); sendBehavior = async () => {}; }
  assert.equal((await db.inquiryNotification.findUniqueOrThrow({ where: { id: slot.id } })).status, "UNKNOWN");
  await service.notifications.retry(...actor(admin), inquiry.id, slot.id, { acknowledgePossibleDuplicate: true }); await service.notifications.waitForDeliveries();
  assert.equal((await db.inquiryNotification.findUniqueOrThrow({ where: { id: slot.id } })).status, "SENT");
});
test("privacy-due inquiries redact data and prohibit late notes, status writes and notification retries", async () => {
  const inquiry = await service.submit({ ...input(), propertyId }); await service.notifications.waitForDeliveries();
  await service.addNote(...actor(agent), inquiry.id, { body: "Fictional personal follow-up text" });
  const createdAt = new Date(now); createdAt.setUTCFullYear(createdAt.getUTCFullYear() - 2);
  await db.inquiry.update({ where: { id: inquiry.id }, data: { createdAt } });
  const redacted = await service.read(...actor(agent), inquiry.id); assert.equal(redacted.email, null); assert.equal(redacted.message, null); assert.equal(redacted.propertySnapshot, null);
  assert.equal((await service.notes(...actor(agent), inquiry.id, new URLSearchParams())).data[0].body, null);
  await assert.rejects(service.addNote(...actor(agent), inquiry.id, { body: "Must not recreate personal data" }), denied(409));
  await assert.rejects(service.status(...actor(agent), inquiry.id, { status: "CONTACTED" }, redacted.etag), denied(409));
  const slot = await db.inquiryNotification.findFirstOrThrow({ where: { inquiryId: inquiry.id } });
  await assert.rejects(service.notifications.retry(...actor(admin), inquiry.id, slot.id, {}), denied(409));
});
test("missing administrator configuration leaves a recoverable slot and Resend bodies are escaped with mocked SDK HTTP", async () => {
  await db.siteSettings.delete({ where: { id: 1 } }); const inquiry = await service.submit(input()); await service.notifications.waitForDeliveries();
  const slot = await db.inquiryNotification.findFirstOrThrow({ where: { inquiryId: inquiry.id, recipientKind: "ADMINISTRATOR" } }); assert.equal(slot.lastErrorCode, "RECIPIENT_UNAVAILABLE");
  await db.siteSettings.create({ data: { contactEmail: "hello@primehaven.example", administratorNotificationEmail: "notifications@primehaven.ng", phone: "+2348000000002", whatsappNumber: "+2348000000002", address: "Fictional agency" } });
  await service.notifications.retry(...actor(admin), inquiry.id, slot.id, {}); await service.notifications.waitForDeliveries();
  const originalFetch = globalThis.fetch, oldToken = process.env.RESEND_API_KEY, oldFrom = process.env.RESEND_FROM_EMAIL, oldEnabled = process.env.EMAIL_ENABLED;
  process.env.EMAIL_ENABLED = "true"; process.env.RESEND_API_KEY = "mock-token"; process.env.RESEND_FROM_EMAIL = "mock@example.test";
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), "https://api.resend.com/emails");
    const body = JSON.parse(options!.body as string); assert(body.html.includes("&lt;script&gt;")); assert(!body.html.includes("<script>")); assert(body.text.includes("<script>"));
    return new Response(JSON.stringify({ id: "mock-message-id" }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try { await new ResendInquiryMailer().sendInquiry({ recipientEmail: "mock@example.test", recipientName: "Mock", recipientKind: "ADMINISTRATOR", inquiry: { ...(await db.inquiry.findUniqueOrThrow({ where: { id: inquiry.id } })), message: "<script>Fictional test</script>" } }); }
  finally { globalThis.fetch = originalFetch; for (const [name, value] of Object.entries({ EMAIL_ENABLED: oldEnabled, RESEND_API_KEY: oldToken, RESEND_FROM_EMAIL: oldFrom })) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } }
});

test("missing or invalid private recipient never falls back to the public fictional address", async () => {
  for (const configured of [null, "hello@primehaven.example"]) {
    await db.siteSettings.update({ where: { id: 1 }, data: { administratorNotificationEmail: configured } });
    const inquiry = await service.submit({ ...input(), propertyId });
    await service.notifications.waitForDeliveries();
    const slots = await db.inquiryNotification.findMany({ where: { inquiryId: inquiry.id } });
    assert.equal(slots.find(item => item.recipientKind === "ADMINISTRATOR")?.lastErrorCode, "RECIPIENT_UNAVAILABLE");
    assert.equal(slots.find(item => item.recipientKind === "VISITOR")?.status, "SENT");
    assert.equal(slots.find(item => item.recipientKind === "OWNING_AGENT")?.status, "SENT");
    assert(!delivered.some(mail => mail.inquiry.id === inquiry.id && mail.recipientKind === "ADMINISTRATOR"));
  }
  await db.siteSettings.update({ where: { id: 1 }, data: { administratorNotificationEmail: "notifications@primehaven.ng" } });
});

test("disabled email keeps submitted inquiries and retryable notifications without provider requests", async () => {
  const originalFetch = globalThis.fetch, previous = process.env.EMAIL_ENABLED;
  let requests = 0;
  try {
    process.env.EMAIL_ENABLED = "false";
    globalThis.fetch = async () => { requests++; throw new Error("Provider HTTP must be disabled"); };
    const realMailerService = new InquiryService(db, key, undefined, () => new Date(now));
    const result = await realMailerService.submit({ ...input(), propertyId });
    await realMailerService.notifications.waitForDeliveries();
    const slots = await db.inquiryNotification.findMany({ where: { inquiryId: result.id } });
    assert.equal(result.status, "NEW");
    assert.equal(slots.length, 3);
    assert(slots.every(slot => slot.status === "FAILED" && slot.sentAt === null && slot.lastErrorCode === "DELIVERY_FAILED"));
    const retried = await realMailerService.notifications.retry(...actor(admin), result.id, slots[0]!.id, {});
    assert.equal(retried.status, "SENDING");
    await realMailerService.notifications.waitForDeliveries();
    const failedAgain = await db.inquiryNotification.findUniqueOrThrow({ where: { id: slots[0]!.id } });
    assert.equal(failedAgain.status, "FAILED");
    assert.equal(failedAgain.sentAt, null);
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) delete process.env.EMAIL_ENABLED; else process.env.EMAIL_ENABLED = previous;
  }
});


test("stranded Pending records are recoverable and cancellation fences an in-flight send", async () => {
  const inquiry = await service.submit(input()); await service.notifications.waitForDeliveries();
  const slot = await db.inquiryNotification.findFirstOrThrow({ where: { inquiryId: inquiry.id, recipientKind: "VISITOR" } });
  await db.inquiryNotification.update({ where: { id: slot.id }, data: { status: "PENDING", sendToken: null, startedAt: null, sentAt: null, lastErrorCode: null, createdAt: new Date(now) } });
  await assert.rejects(service.notifications.retry(...actor(admin), inquiry.id, slot.id, {}), denied(409));
  now += 120001;
  let release!: () => void, started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; }), sending = new Promise<void>(resolve => { started = resolve; });
  sendBehavior = async () => { started(); await waiting; };
  try {
    const retry = service.notifications.retry(...actor(admin), inquiry.id, slot.id, {});
    await waitForSendStart(sending, retry);
    assert.equal((await db.inquiryNotification.findUniqueOrThrow({ where: { id: slot.id } })).status, "SENDING");
    // Simulate the approved future cleanup protocol using the same parent lock and token fencing.
    await db.$transaction(async tx => {
      await lockInquiry(tx, inquiry.id);
      await tx.inquiry.update({ where: { id: inquiry.id }, data: { anonymizedAt: new Date(now), name: null, phone: null, email: null, message: null,
        propertyTitleSnapshot: null, propertySlugSnapshot: null, propertyReferenceSnapshot: null } });
      await tx.inquiryNotification.update({ where: { id: slot.id }, data: { status: "CANCELLED", sendToken: null, sentAt: null, lastErrorCode: null } });
    });
    release(); await retry;
  } finally { release(); await service.notifications.waitForDeliveries(); sendBehavior = async () => {}; }
  assert.equal((await db.inquiryNotification.findUniqueOrThrow({ where: { id: slot.id } })).status, "CANCELLED");
  await assert.rejects(service.notifications.retry(...actor(admin), inquiry.id, slot.id, {}), denied(409));
});
