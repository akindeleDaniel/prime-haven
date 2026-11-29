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
import { AdministrationService } from "../src/admin/service.js";
import { initializeFictionalSettings } from "../src/admin/settings.js";
import { PropertyService } from "../src/properties/service.js";
import { PublicDiscoveryService } from "../src/public/service.js";
import { InquiryService } from "../src/inquiries/service.js";
import type { InquiryEmail } from "../src/inquiries/email.js";
import { createApp } from "../src/app.js";
import { ApiError } from "../src/http/errors.js";
import { ImageService } from "../src/images/service.js";

const schema = `admin_test_${randomBytes(8).toString("hex")}`, key = randomBytes(32).toString("hex"), origin = "https://prime-haven.test";
let db: ReturnType<typeof createDatabaseClient>, service: AdministrationService, properties: PropertyService, inquiries: InquiryService, auth: AuthService, server: Server, api: string, created = false;
let admin: Awaited<ReturnType<typeof account>>, admin2: typeof admin, agent: typeof admin, other: typeof admin;
let failMail = false;
const mail: InquiryEmail[] = [];
const denied = (status: number) => (error: unknown) => error instanceof ApiError && error.status === status;
const args = (value: typeof admin) => [value.user, value.token] as const;
async function account(role: "AGENT" | "ADMINISTRATOR", active = true) {
  const user = await db.user.create({ data: { role, name: "Fictional staff", email: `${randomUUID()}@example.test`, phone: "+2348000000001", passwordHash: active ? "$2b$12$" + "a".repeat(53) : null, passwordActivatedAt: active ? new Date() : null } });
  const token = randomBytes(32).toString("base64url"), now = Date.now();
  await db.session.create({ data: { userId: user.id, tokenHash: hashToken(token), createdAt: new Date(now), lastActivityAt: new Date(now), idleExpiresAt: new Date(now + 43200000), absoluteExpiresAt: new Date(now + 604800000) } });
  return { user: publicUser(user), token };
}
const request = (path: string, actor?: typeof admin, options: RequestInit = {}) => fetch(api + path, { ...options, headers: { "X-BFF-Key": key, Origin: origin, "X-Prime-Haven-CSRF": "1", "Content-Type": "application/json", ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}), ...options.headers } });
async function listing(owner = agent, published = false) {
  const row = await db.property.create({ data: { ownerId: owner.user.id, title: "Fictional administration test property", description: "This fictional property exists only for automated local backend testing.", purpose: "FOR_SALE", propertyType: "HOUSE", priceNaira: 1000000n, state: "Lagos", city: "Ikeja", neighbourhood: "Fictional district", exactAddress: "Private fictional address", bedrooms: 2, bathrooms: 2, toilets: 2, furnishing: "UNFURNISHED", parkingSpaces: 1,
    ...(published ? { status: "PUBLISHED", slug: `fictional-${randomUUID()}`, publishedAt: new Date() } : {}) } });
  for (let i = 0; i < 3; i++) {
    const asset = await db.cloudinaryAsset.create({ data: { propertyId: row.id, uploadedById: owner.user.id, cloudinaryPublicId: `mock/${randomUUID()}`, lifecycle: "READY", declaredMimeType: "image/jpeg", declaredByteSize: 100, authorizedUntil: new Date(Date.now() + 300000), contentHash: "a".repeat(64), verifiedAt: new Date(), mimeType: "image/jpeg", format: "jpg", byteSize: 100, width: 800, height: 600, deliveryUrl: "https://res.cloudinary.com/mock/image/upload/fictional.jpg" } });
    await db.propertyImage.create({ data: { propertyId: row.id, assetId: asset.id, position: i + 1, isCover: i === 0, caption: "Fictional test image", altText: "Fictional test image" } });
  }
  return properties.adminRead(...args(admin), row.id);
}
before(async () => {
  const url = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  assert.match(schema, /^admin_test_[a-f0-9]{16}$/); await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); created = true;
  url.searchParams.set("schema", schema); db = createDatabaseClient(url.toString());
  for (const migration of (await readdir("prisma/migrations")).filter(name => /^\d/.test(name)).sort()) {
    for (const statement of (await readFile(`prisma/migrations/${migration}/migration.sql`, "utf8")).split(";").filter(value => value.trim())) await db.$executeRawUnsafe(statement);
  }
  admin = await account("ADMINISTRATOR"); admin2 = await account("ADMINISTRATOR"); agent = await account("AGENT"); other = await account("AGENT");
  service = new AdministrationService(db); properties = new PropertyService(db);
  auth = new AuthService(db, () => new Date(), { sendInvitation: async () => {}, sendPasswordReset: async () => {} });
  inquiries = new InquiryService(db, key, { sendInquiry: async value => { if (failMail) throw new Error("Mock failure"); mail.push(value); } });
  server = createServer(createApp({ appOrigin: origin, bffSharedSecret: key }, auth, properties, undefined, new PublicDiscoveryService(db), inquiries, service));
  server.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert(address && typeof address !== "string"); api = `http://127.0.0.1:${address.port}/api/v1`;
}, { timeout: 60000 });
after(async () => {
  await inquiries?.notifications.waitForDeliveries();
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  await db?.$disconnect();
  if (created && /^admin_test_[a-f0-9]{16}$/.test(schema)) await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await prisma.$disconnect();
});

test("administration requires a live Administrator; agent roster is bounded and safely projected", async () => {
  for (const path of ["/admin/agents", "/admin/settings", "/admin/amenities", "/admin/audit-logs"]) {
    assert.equal((await request(path)).status, 401); assert.equal((await request(path, agent)).status, 403);
  }
  const result = await service.agents(...args(admin), new URLSearchParams("activated=true&pageSize=1&sort=name_asc"));
  assert.equal(result.data.length, 1); assert(result.pagination.total >= 2);
  assert(!JSON.stringify(result).match(/passwordHash|tokenHash|failedLogin|lockoutUntil/));
  assert.equal((await request("/admin/agents?pageSize=51", admin)).status, 422);
  assert.equal((await request("/admin/agents?page=1&page=2", admin)).status, 400);
  await assert.rejects(service.accountStatus(...args(admin), admin.user.id, { accountStatus: "DEACTIVATED", mode: "EMERGENCY", reason: "Test" }, '"ignored"'), denied(404));
});

test("settings initialization is concurrent, idempotent, fictional and does not overwrite configuration", async () => {
  await assert.rejects(service.settings(...args(admin)), denied(503));
  const results = await Promise.all([initializeFictionalSettings(db), initializeFictionalSettings(db)]); assert.equal(results.filter(row => row.created).length, 1);
  const initial = await service.settings(...args(admin)); assert.equal(initial.contactEmail, "hello@primehaven.example");
  const updates = await Promise.allSettled([service.updateSettings(...args(admin), { contactEmail: "agency@example.test" }, initial.etag), service.updateSettings(...args(admin2), { phone: "+2348000000009" }, initial.etag)]);
  assert.equal(updates.filter(row => row.status === "fulfilled").length, 1); assert(updates.some(row => row.status === "rejected" && denied(412)(row.reason)));
  const current = await service.settings(...args(admin)); await initializeFictionalSettings(db); assert.deepEqual(await service.settings(...args(admin)), current);
  await assert.rejects(service.updateSettings(...args(admin), { agencyName: "Unapproved" }, current.etag), denied(400));
  for (const input of [{ socialLinks: [{ label: "Test", url: "javascript:alert(1)" }] }, {}]) await assert.rejects(service.updateSettings(...args(admin), input, current.etag), denied(422));
  assert.equal((await request("/public/settings")).status, 200);
});

test("amenities enforce concurrent case-insensitive uniqueness, stale writes and retained inactive selections", async () => {
  const results = await Promise.allSettled([service.createAmenity(...args(admin), { name: " Pool " }), service.createAmenity(...args(admin2), { name: "POOL" })]);
  assert.equal(results.filter(row => row.status === "fulfilled").length, 1); assert(results.some(row => row.status === "rejected" && denied(409)(row.reason)));
  const amenity = (await service.amenities(...args(admin), new URLSearchParams())).data[0]!;
  const draft = await properties.create(...args(agent), { amenityIds: [amenity.id] });
  const inactive = await service.updateAmenity(...args(admin), amenity.id, { isActive: false }, amenity.etag);
  await assert.rejects(service.updateAmenity(...args(admin), amenity.id, { name: "Swimming Pool" }, amenity.etag), denied(412));
  const saved = await properties.edit(...args(agent), draft.id, { amenityIds: [amenity.id] }, draft.etag); assert.equal(saved.amenities[0]!.isActive, false);
  await assert.rejects(properties.create(...args(agent), { amenityIds: [amenity.id] }), denied(422));
  assert.equal((await service.updateAmenity(...args(admin), amenity.id, { name: "Swimming Pool", isActive: true }, inactive.etag)).name, "Swimming Pool");
});

test("Featured cap is globally serialized across administrators and Verified remains independent", async () => {
  const rows = []; for (let i = 0; i < 7; i++) rows.push(await listing(agent, true));
  for (const row of rows.slice(0, 5)) await properties.badges(...args(admin), row.id, { featured: true }, row.etag);
  const results = await Promise.allSettled([properties.badges(...args(admin), rows[5]!.id, { featured: true }, rows[5]!.etag), properties.badges(...args(admin2), rows[6]!.id, { featured: true }, rows[6]!.etag)]);
  assert.equal(results.filter(row => row.status === "fulfilled").length, 1); assert(results.some(row => row.status === "rejected" && denied(409)(row.reason)));
  assert.equal(await db.property.count({ where: { featured: true } }), 6);
  const draft = await listing(); await assert.rejects(properties.badges(...args(admin), draft.id, { featured: true }, draft.etag), denied(409));
  const verified = await properties.badges(...args(admin), draft.id, { verified: true }, draft.etag); assert(verified.verified); assert(!verified.featured);
  await assert.rejects(properties.badges(...args(agent), draft.id, { verified: true }, verified.etag), denied(403));
  await assert.rejects(properties.badges(...args(admin), draft.id, { verified: false }, draft.etag), denied(412));
});

test("administrator edits enforce merged completeness and clear material Verified metadata without changing publication identity", async () => {
  const initial = await listing(agent, true), verified = await properties.badges(...args(admin), initial.id, { verified: true }, initial.etag);
  await assert.rejects(properties.adminEdit(...args(admin), initial.id, { content: { title: null } }, verified.etag), denied(422));
  await assert.rejects(properties.adminEdit(...args(admin), initial.id, { gallery: initial.gallery.slice(0, 2).map(image => ({ assetId: image.assetId, caption: image.caption, isCover: image.isCover })) }, verified.etag), denied(422));
  const edited = await properties.adminEdit(...args(admin), initial.id, { content: { priceNaira: "2000000" } }, verified.etag);
  assert.equal(edited.status, "PUBLISHED"); assert.equal(edited.slug, initial.slug); assert.deepEqual(edited.publishedAt, initial.publishedAt); assert(!edited.verified); assert.equal(edited.verifiedById, null); assert.equal(edited.verifiedAt, null);
  await assert.rejects(properties.adminEdit(...args(agent), initial.id, { content: { city: "Other" } }, edited.etag), denied(403));
});

test("reassignment transfers existing inquiry access and failed notification delivery to the current owner", async () => {
  const property = await listing(agent, true); failMail = true;
  const inquiry = await inquiries.submit({ propertyId: property.id, name: "Fictional visitor", phone: "+2348012345678", email: "visitor@example.test", message: `Fictional reassignment question ${randomUUID()}`, inquiryType: "GENERAL", consent: true, website: "" });
  await inquiries.notifications.waitForDeliveries(); failMail = false;
  const transferred = await properties.reassign(...args(admin), property.id, { ownerId: other.user.id }, property.etag);
  assert.equal(transferred.slug, property.slug); assert.deepEqual(transferred.publishedAt, property.publishedAt); assert.equal(transferred.status, property.status);
  await assert.rejects(inquiries.read(...args(agent), inquiry.id), denied(404)); assert.equal((await inquiries.read(...args(other), inquiry.id)).id, inquiry.id);
  const slot = await db.inquiryNotification.findUniqueOrThrow({ where: { inquiryId_recipientKind: { inquiryId: inquiry.id, recipientKind: "OWNING_AGENT" } } });
  await inquiries.notifications.retry(...args(admin), inquiry.id, slot.id, {}); await inquiries.notifications.waitForDeliveries();
  const notification = mail.find(row => row.inquiry.id === inquiry.id && row.recipientKind === "OWNING_AGENT"); assert(notification); assert.equal(notification.recipientEmail, other.user.email);
  const unactivated = await account("AGENT", false);
  await assert.rejects(properties.reassign(...args(admin), property.id, { ownerId: unactivated.user.id }, transferred.etag), denied(409));
  await assert.rejects(properties.reassign(...args(agent), property.id, { ownerId: agent.user.id }, transferred.etag), denied(403));
  await assert.rejects(properties.reassign(...args(admin), property.id, { ownerId: agent.user.id }, property.etag), denied(412));
});

test("normal deactivation includes Archived assignments; emergency revokes sessions, unpublishes and never auto-restores", async () => {
  const owner = await account("AGENT"), property = await listing(owner, true);
  const selected = await db.property.findFirstOrThrow({ where: { featured: true } });
  const current = await properties.adminRead(...args(admin), selected.id); await properties.badges(...args(admin), current.id, { featured: false }, current.etag);
  const featured = await properties.badges(...args(admin), property.id, { verified: true, featured: true }, property.etag);
  const agentAccount = await service.agent(...args(admin), owner.user.id);
  await assert.rejects(service.accountStatus(...args(admin), owner.user.id, { accountStatus: "DEACTIVATED", mode: "NORMAL" }, agentAccount.etag), denied(409));
  await db.property.update({ where: { id: property.id }, data: { status: "ARCHIVED", archivedAt: new Date(), featured: false, featuredAt: null } });
  await assert.rejects(service.accountStatus(...args(admin), owner.user.id, { accountStatus: "DEACTIVATED", mode: "NORMAL" }, agentAccount.etag), denied(409));
  await db.property.update({ where: { id: property.id }, data: { status: "UNDER_OFFER", archivedAt: null, featured: true, featuredAt: new Date() } });
  await assert.rejects(service.accountStatus(...args(admin), owner.user.id, { accountStatus: "DEACTIVATED", mode: "EMERGENCY" }, agentAccount.etag), denied(422));
  const inactive = await service.accountStatus(...args(admin), owner.user.id, { accountStatus: "DEACTIVATED", mode: "EMERGENCY", reason: "Private security explanation" }, agentAccount.etag);
  await assert.rejects(auth.authenticate(owner.token), denied(401));
  const hidden = await properties.adminRead(...args(admin), property.id); assert.equal(hidden.status, "DRAFT"); assert(!hidden.featured); assert.equal(hidden.slug, featured.slug); assert(hidden.verified);
  const restored = await service.accountStatus(...args(admin), owner.user.id, { accountStatus: "ACTIVE" }, inactive.etag); assert.equal(restored.accountStatus, "ACTIVE"); await assert.rejects(auth.authenticate(owner.token), denied(401)); assert.equal((await properties.adminRead(...args(admin), property.id)).status, "DRAFT");
  assert(!JSON.stringify(await db.auditLog.findMany({ where: { affectedUserId: owner.user.id } })).includes("Private security explanation"));
});

test("reassignment and ordinary deactivation serialize without leaving properties on an ineligible target", async () => {
  const target = await account("AGENT"), property = await listing(), agentAccount = await service.agent(...args(admin), target.user.id);
  const results = await Promise.allSettled([properties.reassign(...args(admin), property.id, { ownerId: target.user.id }, property.etag), service.accountStatus(...args(admin2), target.user.id, { accountStatus: "DEACTIVATED", mode: "NORMAL" }, agentAccount.etag)]);
  assert.equal(results.filter(row => row.status === "fulfilled").length, 1); assert(results.some(row => row.status === "rejected" && denied(409)(row.reason)));
  const current = await db.user.findUniqueOrThrow({ where: { id: target.user.id } }); if (current.accountStatus === "DEACTIVATED") assert.equal(await db.property.count({ where: { ownerId: target.user.id } }), 0);
});

test("permanent deletion rejects history/dependents and preserves audit references and recoverable asset cleanup", async () => {
  const property = await listing(), assets = property.gallery.map(image => image.assetId);
  await assert.rejects(properties.remove(...args(other), property.id, property.etag, false), denied(404));
  const results = await Promise.allSettled([properties.remove(...args(admin), property.id, property.etag), properties.remove(...args(admin2), property.id, property.etag)]); assert.equal(results.filter(row => row.status === "fulfilled").length, 1);
  assert.equal(await db.property.findUnique({ where: { id: property.id } }), null);
  const pending = await db.cloudinaryAsset.findMany({ where: { id: { in: assets } } }); assert(pending.every(row => row.propertyId === null && row.lifecycle === "DELETE_PENDING" && row.deleteAfter));
  const event = await db.auditLog.findFirstOrThrow({ where: { action: "PROPERTY_DELETED", subjectReference: property.reference } }); assert.equal(event.propertyId, null);
  const history = await listing(agent, true); await db.property.update({ where: { id: history.id }, data: { status: "DRAFT" } }); const read = await properties.adminRead(...args(admin), history.id); await assert.rejects(properties.remove(...args(admin), read.id, read.etag), denied(409));
  const dependent = await listing(); await db.inquiry.create({ data: { propertyId: dependent.id, inquiryType: "GENERAL", consentAcceptedAt: new Date() } }); await assert.rejects(properties.remove(...args(admin), dependent.id, dependent.etag), denied(409));
});

test("audit browsing filters immutable safe records with stable bounded pagination", async () => {
  const result = await service.auditLogs(...args(admin), new URLSearchParams(`action=PROPERTY_DELETED&sort=created_asc&pageSize=1`)); assert.equal(result.data.length, 1);
  assert.deepEqual(Object.keys(result.data[0]!).sort(), ["action", "actorId", "createdAt", "id", "subjectReference", "subjectType", "summary"]);
  await assert.rejects(service.auditLogs(...args(admin), new URLSearchParams("action=UNKNOWN")), denied(422));
  await assert.rejects(service.auditLogs(...args(admin), new URLSearchParams("from=2026-12-01T00:00:00Z&to=2026-01-01T00:00:00Z")), denied(422));
  assert.equal((await service.auditLogs(...args(admin), new URLSearchParams("action=INQUIRY_DELETED"))).pagination.total, 0);
});

test("invitation resend requires the current account ETag and concurrent replacement succeeds once", async () => {
  const created = await auth.createAgent(admin.user.id, { name: "Fictional invited agent", email: "invited@example.test", phone: "+2348000000007" });
  await assert.rejects(auth.resendAgentInvitation(admin.user.id, created.agent.id), denied(428));
  const results = await Promise.allSettled([auth.resendAgentInvitation(admin.user.id, created.agent.id, created.agent.etag), auth.resendAgentInvitation(admin2.user.id, created.agent.id, created.agent.etag)]);
  assert.equal(results.filter(row => row.status === "fulfilled").length, 1); assert(results.some(row => row.status === "rejected" && denied(412)(row.reason)));
  assert.equal(await db.invitation.count({ where: { userId: created.agent.id, revokedAt: null, consumedAt: null } }), 1);
  const current = await service.agent(...args(admin), created.agent.id); assert.notEqual(current.etag, created.agent.etag);
  const attempts = await Promise.allSettled([service.accountStatus(...args(admin), admin2.user.id, { accountStatus: "DEACTIVATED", mode: "NORMAL" }, current.etag), service.accountStatus(...args(admin2), admin.user.id, { accountStatus: "DEACTIVATED", mode: "NORMAL" }, current.etag)]);
  assert(attempts.every(row => row.status === "rejected" && denied(404)(row.reason)));
  assert.equal(await db.user.count({ where: { role: "ADMINISTRATOR", accountStatus: "ACTIVE" } }), 2);
});

test("administrator and Closed-owner gallery edits validate completeness; failed cleanup remains retryable after deletion", async () => {
  const property = await listing(agent, true);
  const images = new ImageService(db, { upload: async () => { throw new Error("Unexpected mock upload"); }, inspect: async () => { throw new Error("Unexpected mock inspect"); }, destroy: async () => { throw new Error("Mock cleanup outage"); } }, key);
  const gallery = property.gallery.map(image => ({ assetId: image.assetId, caption: image.caption, altText: image.altText, isCover: image.isCover }));
  await assert.rejects(images.gallery(...args(agent), property.id, { gallery }, property.etag), denied(409));
  const edited = await images.gallery(...args(admin), property.id, { gallery: gallery.map(image => ({ ...image, caption: "Fictional replacement description" })) }, property.etag); assert.equal(edited.status, "PUBLISHED");
  await db.property.update({ where: { id: property.id }, data: { status: "CLOSED" } });
  const closed = await properties.read(...args(agent), property.id);
  await assert.rejects(images.gallery(...args(agent), property.id, { gallery: gallery.slice(0, 2) }, closed.etag), denied(422));
  const saved = await images.gallery(...args(agent), property.id, { gallery }, closed.etag); assert.equal(saved.gallery.length, 3);
  const draft = await listing(); await properties.remove(...args(admin), draft.id, draft.etag);
  const result = await images.cleanup(100); assert(result.failed >= 3);
  const assets = await db.cloudinaryAsset.findMany({ where: { id: { in: draft.gallery.map(image => image.assetId) } } });
  assert(assets.every(row => row.lifecycle === "DELETE_PENDING" && row.lastErrorCode === "CLOUDINARY_DELETE_FAILED" && row.deleteAfter! > new Date()));
});

test("HTTP deletion accepts no body, rejects supplied JSON and enforces preconditions", async () => {
  const property = await listing();
  assert.equal((await request(`/admin/properties/${property.id}`, admin, { method: "DELETE", body: "{}", headers: { "If-Match": property.etag } })).status, 400);
  assert.equal((await request(`/admin/properties/${property.id}`, admin, { method: "DELETE" })).status, 428);
  assert.equal((await request(`/admin/properties/${property.id}`, admin, { method: "DELETE", headers: { "If-Match": property.etag } })).status, 204);
});
