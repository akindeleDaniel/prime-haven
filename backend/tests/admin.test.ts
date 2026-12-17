import sharp from "sharp";
import { ProfileService, meEtag } from "../src/auth/profile.js";
import { CloudinaryUploadError } from "../src/images/cloudinary.js";
import { MockCloudinary } from "./cloudinary.mock.js";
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
import { initializeAmenities, initialAmenities } from "../src/admin/amenity-initialization.js";
import { PropertyService } from "../src/properties/service.js";
import { PublicDiscoveryService } from "../src/public/service.js";
import { InquiryService } from "../src/inquiries/service.js";
import type { InquiryEmail } from "../src/inquiries/email.js";
import { createApp } from "../src/app.js";
import { createRateLimiter } from "../src/auth/middleware.js";
import { ApiError } from "../src/http/errors.js";
import { ImageService } from "../src/images/service.js";
import { useOrdinaryAdministratorSessions } from "./test-environment.js";

const schema = `admin_test_${randomBytes(8).toString("hex")}`, key = randomBytes(32).toString("hex"), origin = "https://prime-haven.test";
let db: ReturnType<typeof createDatabaseClient>, service: AdministrationService, properties: PropertyService, inquiries: InquiryService, auth: AuthService, server: Server, api: string, created = false;
let admin: Awaited<ReturnType<typeof account>>, admin2: typeof admin, agent: typeof admin, other: typeof admin;
const cloudinary = new MockCloudinary();
let profiles: ProfileService;
let failMail = false;
const mail: InquiryEmail[] = [];
const denied = (status: number) => (error: unknown) => error instanceof ApiError && error.status === status;
const restoreTestEnvironment = useOrdinaryAdministratorSessions();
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
    submittedAt: new Date(),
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
  profiles = new ProfileService(db, cloudinary);
  server = createServer(createApp({ appOrigin: origin, bffSharedSecret: key }, auth, properties, undefined, new PublicDiscoveryService(db), inquiries, service, profiles, createRateLimiter(db, key)));
  server.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert(address && typeof address !== "string"); api = `http://127.0.0.1:${address.port}/api/v1`;
}, { timeout: 60000 });
after(async () => {
  try {
    await inquiries?.notifications.waitForDeliveries();
    if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
    await db?.$disconnect();
    if (created && /^admin_test_[a-f0-9]{16}$/.test(schema)) await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await prisma.$disconnect();
  } finally {
    restoreTestEnvironment();
  }
});

test("agent property listing keeps owner, status, sort and pagination boundaries", async () => {
  const earlier = await db.property.create({ data: { ownerId: agent.user.id, title: "Earlier private draft", createdAt: new Date("2026-01-01T00:00:00.000Z") } });
  const later = await db.property.create({ data: { ownerId: agent.user.id, title: "Later private draft", createdAt: new Date("2026-01-02T00:00:00.000Z") } });
  const otherOwner = await db.property.create({ data: { ownerId: other.user.id, title: "Other owner draft" } });
  try {
    const first = await properties.list(...args(agent), new URLSearchParams("status=DRAFT&pageSize=1&page=1&sort=created_desc"));
    const second = await properties.list(...args(agent), new URLSearchParams("status=DRAFT&pageSize=1&page=2&sort=created_desc"));
    assert.equal(first.pagination.total, 2);
    assert.equal(first.pagination.totalPages, 2);
    assert.equal(first.data[0]?.id, later.id);
    assert.equal(second.data[0]?.id, earlier.id);
    assert.equal((await properties.list(...args(agent), new URLSearchParams("status=PENDING_REVIEW"))).pagination.total, 0);
    assert.equal((await properties.list(...args(other), new URLSearchParams())).data[0]?.id, otherOwner.id);
    await assert.rejects(properties.list(...args(admin), new URLSearchParams()), denied(403));
  } finally {
    await db.property.deleteMany({ where: { id: { in: [earlier.id, later.id, otherOwner.id] } } });
  }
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
  const results = await Promise.all([initializeFictionalSettings(db, "local"), initializeFictionalSettings(db, "local")]); assert.equal(results.filter(row => row.created).length, 1);
  const initial = await service.settings(...args(admin)); assert.equal(initial.contactEmail, "hello@primehaven.example"); assert.equal(initial.administratorNotificationEmail, null); assert.equal(initial.featuredPropertyCount, 6);
  const updates = await Promise.allSettled([service.updateSettings(...args(admin), { contactEmail: "agency@example.test" }, initial.etag), service.updateSettings(...args(admin2), { phone: "+2348000000009" }, initial.etag)]);
  assert.equal(updates.filter(row => row.status === "fulfilled").length, 1); assert(updates.some(row => row.status === "rejected" && denied(412)(row.reason)));
  const current = await service.settings(...args(admin)); await initializeFictionalSettings(db, "local"); assert.deepEqual(await service.settings(...args(admin)), current);
  for (const address of ["hello@primehaven.example", "operator@example.com", "operator@example.test", "invalid"])
    await assert.rejects(service.updateSettings(...args(admin), { administratorNotificationEmail: address }, current.etag), denied(422));
  const privateSettings = await service.updateSettings(...args(admin), { administratorNotificationEmail: "notifications@primehaven.ng" }, current.etag);
  assert.equal(privateSettings.administratorNotificationEmail, "notifications@primehaven.ng");
  assert.equal((await request("/admin/settings")).status, 401);
  assert.equal((await request("/admin/settings", agent)).status, 403);
  assert.equal((await (await request("/admin/settings", admin)).json()).data.administratorNotificationEmail, "notifications@primehaven.ng");
  assert.equal((await new PublicDiscoveryService(db).settings()).contactEmail, current.contactEmail);
  assert(!("administratorNotificationEmail" in await new PublicDiscoveryService(db).settings()));
  assert(!("administratorNotificationEmail" in (await (await request("/public/settings")).json()).data));
  const cleared = await service.updateSettings(...args(admin), { administratorNotificationEmail: null }, privateSettings.etag);
  assert.equal(cleared.administratorNotificationEmail, null);
  const nextCurrent = cleared;
  const configured = await service.updateSettings(...args(admin), { featuredPropertyCount: 3 }, nextCurrent.etag);
  assert.equal(configured.featuredPropertyCount, 3);
  assert.equal((await new PublicDiscoveryService(db).settings()).featuredPropertyCount, 3);
  await assert.rejects(service.updateSettings(...args(agent), { featuredPropertyCount: 0 }, configured.etag), denied(403));
  for (const count of [-1, 7, 1.5, "3"]) await assert.rejects(service.updateSettings(...args(admin), { featuredPropertyCount: count }, configured.etag), denied(422));
  const hidden = await service.updateSettings(...args(admin), { featuredPropertyCount: 0 }, configured.etag);
  assert.equal((await new PublicDiscoveryService(db).settings()).featuredPropertyCount, 0);
  const restored = await service.updateSettings(...args(admin), { featuredPropertyCount: 6 }, hidden.etag);
  await assert.rejects(service.updateSettings(...args(admin), { agencyName: "Unapproved" }, restored.etag), denied(400));
  for (const input of [{ socialLinks: [{ label: "Test", url: "javascript:alert(1)" }] }, {}]) await assert.rejects(service.updateSettings(...args(admin), input, restored.etag), denied(422));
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

test("amenity deletion preserves properties, advances versions and audits affected listings", async () => {
  const unused = await service.createAmenity(...args(admin), { name: `Unused ${randomUUID()}` });
  const emptyPreview = await service.amenityDeletionPreview(...args(admin), unused.id);
  assert.equal(emptyPreview.propertyCount, 0);
  await service.deleteAmenity(...args(admin), unused.id, { propertyCount: 0, publishedCount: 0 }, emptyPreview.etag);
  assert.equal(await db.amenity.findUnique({ where: { id: unused.id } }), null);

  const amenity = await service.createAmenity(...args(admin), { name: `Cinema ${randomUUID()}`, iconKey: "home" });
  const draft = await properties.create(...args(agent), { amenityIds: [amenity.id] });
  const published = await listing(agent, true);
  await db.propertyAmenity.create({ data: { propertyId: published.id, amenityId: amenity.id } });
  const publishedBefore = await properties.adminRead(...args(admin), published.id);
  const changed = await service.updateAmenity(...args(admin), amenity.id, { name: "Private cinema", iconKey: "service" }, amenity.etag);
  const draftAfterRename = await properties.read(...args(agent), draft.id);
  assert.equal(draftAfterRename.amenities[0]?.name, "Private cinema");
  assert.equal(draftAfterRename.amenities[0]?.iconKey, "service");
  assert.notEqual(draftAfterRename.etag, draft.etag);
  assert.notEqual((await properties.adminRead(...args(admin), published.id)).etag, publishedBefore.etag);
  const publicDetail = await new PublicDiscoveryService(db).detail(published.slug!);
  assert("amenities" in publicDetail && publicDetail.amenities.some(item => item.name === "Private cinema" && item.iconKey === "service"));

  const preview = await service.amenityDeletionPreview(...args(admin), amenity.id);
  assert.deepEqual([preview.propertyCount, preview.publishedCount], [2, 1]);
  await assert.rejects(service.deleteAmenity(...args(agent), amenity.id, { propertyCount: 2, publishedCount: 1 }, preview.etag), denied(403));
  await assert.rejects(service.deleteAmenity(...args(admin), amenity.id, { propertyCount: 1, publishedCount: 1 }, preview.etag), denied(409));
  const deleted = await service.deleteAmenity(...args(admin), amenity.id, { propertyCount: 2, publishedCount: 1 }, changed.etag);
  assert.deepEqual([deleted.propertyCount, deleted.publishedCount], [2, 1]);
  assert.equal(await db.propertyAmenity.count({ where: { amenityId: amenity.id } }), 0);
  assert.equal((await db.property.findUniqueOrThrow({ where: { id: published.id } })).status, "PUBLISHED");
  assert.notEqual((await properties.read(...args(agent), draft.id)).etag, draftAfterRename.etag);
  await assert.rejects(properties.edit(...args(agent), draft.id, { amenityIds: [amenity.id] }, draftAfterRename.etag), denied(412));
  const latest = await properties.read(...args(agent), draft.id);
  await assert.rejects(properties.edit(...args(agent), draft.id, { amenityIds: [amenity.id] }, latest.etag), denied(422));
  assert.equal((await new PublicDiscoveryService(db).detail(published.slug!)).amenities.length, 0);
  assert.equal(await db.auditLog.count({ where: { action: "AMENITY_DELETED", subjectReference: amenity.id } }), 1);
});

test("initial FRS amenities are repeatable and preserve inactive names and associations", async () => {
  const before = await db.amenity.findMany({ select: { name: true } });
  const existing = await db.amenity.create({ data: { name: "  WATER SUPPLY  " } });
  const draft = await properties.create(...args(agent), { amenityIds: [existing.id] });
  const existingEtag = (await service.amenities(...args(admin), new URLSearchParams())).data.find(row => row.id === existing.id)!.etag;
  await service.updateAmenity(...args(admin), existing.id, { isActive: false }, existingEtag);
  const first = await initializeAmenities(db);
  const expectedNew = initialAmenities.filter(name => ![...before.map(item => item.name), "WATER SUPPLY"].some(existingName => existingName.trim().toLowerCase() === name.toLowerCase()));
  assert.equal(first.created.length, expectedNew.length);
  const second = await initializeAmenities(db);
  assert.equal(second.created.length, 0);
  assert.equal(await db.amenity.count(), before.length + 1 + expectedNew.length);
  assert.equal((await db.amenity.findUniqueOrThrow({ where: { id: existing.id } })).isActive, false);
  assert.equal((await db.amenity.findUniqueOrThrow({ where: { id: existing.id } })).name, "  WATER SUPPLY  ");
  const choice = await db.amenity.findUniqueOrThrow({ where: { name: "Fitted kitchen" } });
  const saved = await properties.edit(...args(agent), draft.id, { amenityIds: [existing.id, choice.id] }, draft.etag);
  assert.deepEqual(new Set((await properties.read(...args(agent), draft.id)).amenityIds), new Set([existing.id, choice.id]));
  assert((await properties.preview(...args(agent), draft.id)).amenities.some(item => item.id === choice.id));
  assert((await properties.adminRead(...args(admin), draft.id)).amenities.some(item => item.id === choice.id));
  assert.equal(saved.amenities.find(item => item.id === existing.id)?.isActive, false);
  const catalogue = await request("/public/amenities?pageSize=50");
  assert.equal(catalogue.status, 200);
  const body = await catalogue.json() as { data: { name: string; isActive: boolean }[] };
  assert(body.data.some(item => item.name === "Fitted kitchen" && item.isActive));
  assert(!body.data.some(item => item.name.trim().toLowerCase() === "water supply"));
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
test("featuring and unfeaturing change only placement metadata and record the actor", async () => {
  const selected = await db.property.findFirstOrThrow({ where: { featured: true } });
  const previous = await properties.adminRead(...args(admin), selected.id);
  const removed = await properties.badges(...args(admin), selected.id, { featured: false }, previous.etag);
  assert.equal(removed.status, previous.status); assert.equal(removed.verified, previous.verified); assert.equal(removed.content.title, previous.content.title);
  assert.equal(removed.featured, false); assert.equal(removed.featuredAt, null);
  const restored = await properties.badges(...args(admin), selected.id, { featured: true }, removed.etag);
  assert.equal(restored.status, previous.status); assert.equal(restored.verified, previous.verified); assert.equal(restored.content.title, previous.content.title);
  assert.equal(restored.featured, true);
  const events = await db.auditLog.findMany({ where: { propertyId: selected.id, action: "PROPERTY_BADGES_CHANGED" }, orderBy: { createdAt: "desc" }, take: 2 });
  assert.equal(events.length, 2); assert(events.every(event => event.actorId === admin.user.id));
  assert(events.some(event => event.summary.includes("Featured true -> false")));
  assert(events.some(event => event.summary.includes("Featured false -> true")));
  await assert.rejects(properties.badges(...args(agent), selected.id, { featured: false }, restored.etag), denied(403));
});

test("administrator content edits have no route and cannot use agent or image writes", async () => {
  const initial = await listing(agent, true);
  const response = await request(`/admin/properties/${initial.id}`, admin, { method: "PATCH", body: JSON.stringify({ content: { priceNaira: "2000000" } }), headers: { "If-Match": initial.etag } });
  assert.equal(response.status, 404);
  const agentRoute = await request(`/agent/properties/${initial.id}`, admin, { method: "PATCH", body: JSON.stringify({ content: { priceNaira: "2000000" } }), headers: { "If-Match": initial.etag } });
  assert.equal(agentRoute.status, 403);
  const imageRoute = await request(`/properties/${initial.id}/images`, admin, { method: "PUT", body: JSON.stringify({ gallery: [] }), headers: { "If-Match": initial.etag } });
  assert.equal(imageRoute.status, 403);
  const uploadRoute = await request(`/properties/${initial.id}/uploads`, admin, { method: "POST", body: JSON.stringify({ fileName: "fictional.jpg", byteSize: 100, mimeType: "image/jpeg" }) });
  assert.equal(uploadRoute.status, 403);
  assert.equal((await properties.adminRead(...args(admin), initial.id)).content.priceNaira, initial.content.priceNaira);
});

test("administrator unpublish requires feedback and archive/restore retain publication history", async () => {
  const published = await listing(agent, true);
  await assert.rejects(properties.changeStatus(...args(admin), published.id, { status: "DRAFT" }, published.etag, true), denied(422));
  const unpublished = await properties.changeStatus(...args(admin), published.id, { status: "DRAFT", reason: "Agent should correct the fictional listing description." }, published.etag, true);
  assert.equal(unpublished.status, "DRAFT"); assert.equal(unpublished.rejectionReason, "Agent should correct the fictional listing description.");
  assert.deepEqual(unpublished.publishedAt, published.publishedAt); assert.equal(unpublished.slug, published.slug);
  const archived = await properties.changeStatus(...args(admin), published.id, { status: "ARCHIVED" }, unpublished.etag, true);
  assert("archivedAt" in archived);
  assert.equal(archived.status, "ARCHIVED"); assert(archived.archivedAt);
  await assert.rejects(properties.changeStatus(...args(admin), published.id, { status: "DRAFT" }, unpublished.etag, true), denied(412));
  const restored = await properties.changeStatus(...args(admin), published.id, { status: "DRAFT" }, archived.etag, true);
  assert.equal(restored.status, "DRAFT"); assert.equal(restored.archivedAt, null); assert.deepEqual(restored.publishedAt, published.publishedAt);
  assert.equal(restored.slug, published.slug);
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
  const selected = await db.property.findFirst({ where: { featured: true } });
  if (selected) {
    const current = await properties.adminRead(...args(admin), selected.id);
    await properties.badges(...args(admin), current.id, { featured: false }, current.etag);
  }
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
  assert.equal(property.canPermanentlyDelete, false);
  assert.equal((await properties.read(...args(agent), property.id)).canPermanentlyDelete, true);
  const listed = await properties.list(...args(agent), new URLSearchParams("status=DRAFT"));
  assert.equal(listed.data.find(item => item.id === property.id)?.canPermanentlyDelete, true);
  await assert.rejects(properties.remove(...args(other), property.id, property.etag), denied(404));
  await assert.rejects(properties.remove(...args(admin), property.id, property.etag), denied(403));
  const results = await Promise.allSettled([properties.remove(...args(agent), property.id, property.etag), properties.remove(...args(agent), property.id, property.etag)]); assert.equal(results.filter(row => row.status === "fulfilled").length, 1);
  assert.equal(await db.property.findUnique({ where: { id: property.id } }), null);
  const pending = await db.cloudinaryAsset.findMany({ where: { id: { in: assets } } }); assert(pending.every(row => row.propertyId === null && row.lifecycle === "DELETE_PENDING" && row.deleteAfter));
  const event = await db.auditLog.findFirstOrThrow({ where: { action: "PROPERTY_DELETED", subjectReference: property.reference } }); assert.equal(event.propertyId, null);
  const history = await listing(agent, true); await db.property.update({ where: { id: history.id }, data: { status: "DRAFT" } }); const read = await properties.read(...args(agent), history.id); assert.equal(read.canPermanentlyDelete, false); await assert.rejects(properties.remove(...args(agent), read.id, read.etag), denied(409));
  const dependent = await listing(); await db.inquiry.create({ data: { propertyId: dependent.id, inquiryType: "GENERAL", consentAcceptedAt: new Date() } }); const current = await properties.read(...args(agent), dependent.id); assert.equal(current.canPermanentlyDelete, false); await assert.rejects(properties.remove(...args(agent), dependent.id, dependent.etag), denied(409));
});

test("audit browsing filters immutable safe records with stable bounded pagination", async () => {
  const result = await service.auditLogs(...args(admin), new URLSearchParams(`action=PROPERTY_DELETED&sort=created_asc&pageSize=1`)); assert.equal(result.data.length, 1);
  assert.deepEqual(Object.keys(result.data[0]!).sort(), ["action", "actorId", "createdAt", "id", "subjectReference", "subjectType", "summary"]);
  await assert.rejects(service.auditLogs(...args(admin), new URLSearchParams("action=UNKNOWN")), denied(422));
  await assert.rejects(service.auditLogs(...args(admin), new URLSearchParams("from=2026-12-01T00:00:00Z&to=2026-01-01T00:00:00Z")), denied(422));
  assert.equal((await service.auditLogs(...args(admin), new URLSearchParams("action=INQUIRY_DELETED"))).pagination.total, 0);
});

test("invitation resend requires the current account ETag and concurrent replacement succeeds once", async () => {
  const created = await auth.createAgent(admin.user.id, { name: "Fictional invited agent", email: "invited@example.test", phone: "+2348000000007" }, admin.token);
  await assert.rejects(auth.resendAgentInvitation(admin.user.id, created.agent.id, undefined, admin.token), denied(428));
  const results = await Promise.allSettled([auth.resendAgentInvitation(admin.user.id, created.agent.id, created.agent.etag, admin.token), auth.resendAgentInvitation(admin2.user.id, created.agent.id, created.agent.etag, admin2.token)]);
  assert.equal(results.filter(row => row.status === "fulfilled").length, 1); assert(results.some(row => row.status === "rejected" && denied(412)(row.reason)));
  assert.equal(await db.invitation.count({ where: { userId: created.agent.id, revokedAt: null, consumedAt: null } }), 1);
  const current = await service.agent(...args(admin), created.agent.id); assert.notEqual(current.etag, created.agent.etag);
  const attempts = await Promise.allSettled([service.accountStatus(...args(admin), admin2.user.id, { accountStatus: "DEACTIVATED", mode: "NORMAL" }, current.etag), service.accountStatus(...args(admin2), admin.user.id, { accountStatus: "DEACTIVATED", mode: "NORMAL" }, current.etag)]);
  assert(attempts.every(row => row.status === "rejected" && denied(404)(row.reason)));
  assert.equal(await db.user.count({ where: { role: "ADMINISTRATOR", accountStatus: "ACTIVE" } }), 2);
});

test("only the Closed owner may change the gallery; failed cleanup remains retryable after deletion", async () => {
  const property = await listing(agent, true);
  const images = new ImageService(db, { upload: async () => { throw new Error("Unexpected mock upload"); }, inspect: async () => { throw new Error("Unexpected mock inspect"); }, destroy: async () => { throw new Error("Mock cleanup outage"); } }, key);
  const gallery = property.gallery.map(image => ({ assetId: image.assetId, caption: image.caption, altText: image.altText, isCover: image.isCover }));
  await assert.rejects(images.gallery(...args(agent), property.id, { gallery }, property.etag), denied(409));
  await assert.rejects(images.gallery(...args(admin), property.id, { gallery }, property.etag), denied(403));
  await db.property.update({ where: { id: property.id }, data: { status: "CLOSED" } });
  const closed = await properties.read(...args(agent), property.id);
  await assert.rejects(images.gallery(...args(agent), property.id, { gallery: gallery.slice(0, 2) }, closed.etag), denied(422));
  const saved = await images.gallery(...args(agent), property.id, { gallery }, closed.etag); assert.equal(saved.gallery.length, 3);
  const draft = await listing(); await properties.remove(...args(agent), draft.id, draft.etag);
  const result = await images.cleanup(100); assert(result.failed >= 3);
  const assets = await db.cloudinaryAsset.findMany({ where: { id: { in: draft.gallery.map(image => image.assetId) } } });
  assert(assets.every(row => row.lifecycle === "DELETE_PENDING" && row.lastErrorCode === "CLOUDINARY_DELETE_FAILED" && row.deleteAfter! > new Date()));
});

test("HTTP deletion accepts no body, rejects supplied JSON and enforces preconditions", async () => {
  const property = await listing();
  assert.equal((await request(`/admin/properties/${property.id}`, admin, { method: "DELETE", body: "{}", headers: { "If-Match": property.etag } })).status, 404);
  assert.equal((await request(`/agent/properties/${property.id}`, agent, { method: "DELETE", body: "{}", headers: { "If-Match": property.etag } })).status, 400);
  assert.equal((await request(`/agent/properties/${property.id}`, agent, { method: "DELETE" })).status, 428);
  assert.equal((await request(`/agent/properties/${property.id}`, agent, { method: "DELETE", headers: { "If-Match": property.etag } })).status, 204);
});

test("never-submitted properties stay private, including archived drafts; owner can restore and delete", async () => {
  const row = await db.property.create({ data: { ownerId: agent.user.id, title: "Private draft test" } });
  const owned = await properties.read(...args(agent), row.id);
  assert.equal(owned.canPermanentlyDelete, true);
  assert.equal((await properties.adminList(...args(admin), new URLSearchParams())).data.some(item => item.id === row.id), false);
  await assert.rejects(properties.adminRead(...args(admin), row.id), denied(404));
  await assert.rejects(properties.preview(...args(admin), row.id), denied(404));
  await assert.rejects(properties.changeStatus(...args(admin), row.id, { status: "ARCHIVED" }, owned.etag, true), denied(404));
  await assert.rejects(properties.reassign(...args(admin), row.id, { ownerId: other.user.id }, owned.etag), denied(404));
  await assert.rejects(properties.reassign(...args(admin), row.id, { ownerId: randomUUID() }, owned.etag), denied(404));
  const archived = await properties.changeStatus(...args(agent), row.id, { status: "ARCHIVED" }, owned.etag);
  assert.equal((await properties.list(...args(agent), new URLSearchParams("status=ARCHIVED"))).data.some(item => item.id === row.id), true);
  const archivedRead = await properties.read(...args(agent), row.id);
  assert.equal(archivedRead.status, "ARCHIVED");
  await properties.changeStatus(...args(agent), row.id, { status: "DRAFT" }, archivedRead.etag);
  const restored = await properties.read(...args(agent), row.id);
  await properties.remove(...args(agent), row.id, restored.etag);
  assert.equal(await db.property.findUnique({ where: { id: row.id } }), null);
  assert.equal(archived.status, "ARCHIVED");
});

test("private drafts can be preserved on deactivation and recovered by count only", async () => {
  const source = await account("AGENT");
  const row = await db.property.create({ data: { ownerId: source.user.id, title: "Secret title for privacy assertion" } });
  const detail = await service.agent(...args(admin), source.user.id);
  assert.equal(detail.privateDrafts.count, 1);
  assert(!JSON.stringify(detail).includes(row.title!));
  await assert.rejects(service.accountStatus(...args(admin), source.user.id, { accountStatus: "DEACTIVATED", mode: "NORMAL" }, detail.etag), denied(409));
  const inactive = await service.accountStatus(...args(admin), source.user.id, {
    accountStatus: "DEACTIVATED", mode: "NORMAL", privateDraftDisposition: "PRESERVE", privateDraftsEtag: detail.privateDrafts.etag,
  }, detail.etag);
  assert.equal(inactive.accountStatus, "DEACTIVATED");
  await assert.rejects(auth.authenticate(source.token), denied(401));
  const preserved = await service.agent(...args(admin), source.user.id);
  assert.equal(preserved.privateDrafts.count, 1);
  await assert.rejects(service.recoverPrivateDrafts(...args(admin), source.user.id, { targetAgentId: other.user.id, privateDraftsEtag: '"' + "0".repeat(64) + '"' }, preserved.etag), denied(412));
  await assert.rejects(service.recoverPrivateDrafts(...args(agent), source.user.id, { targetAgentId: other.user.id, privateDraftsEtag: preserved.privateDrafts.etag }, preserved.etag), denied(403));
  const recovered = await service.recoverPrivateDrafts(...args(admin), source.user.id, { targetAgentId: other.user.id, privateDraftsEtag: preserved.privateDrafts.etag }, preserved.etag);
  assert.equal(recovered.privateDrafts.count, 0);
  assert.equal((await db.property.findUniqueOrThrow({ where: { id: row.id } })).ownerId, other.user.id);
  assert.equal((await properties.read(...args(other), row.id)).content.title, row.title);
  await assert.rejects(properties.adminRead(...args(admin), row.id), denied(404));
  const audit = await db.auditLog.findFirstOrThrow({ where: { propertyId: row.id, action: "PROPERTY_REASSIGNED" } });
  assert(!JSON.stringify(audit).includes(row.title!));
});

test("normal deactivation transfers private drafts atomically; emergency revokes before recovery", async () => {
  const source = await account("AGENT");
  const draft = await db.property.create({ data: { ownerId: source.user.id, title: "Private transfer test" } });
  const detail = await service.agent(...args(admin), source.user.id);
  await assert.rejects(service.accountStatus(...args(admin), source.user.id, {
    accountStatus: "DEACTIVATED", mode: "NORMAL", privateDraftDisposition: "REASSIGN",
    privateDraftTargetAgentId: other.user.id, privateDraftsEtag: '"' + "0".repeat(64) + '"',
  }, detail.etag), denied(412));
  assert.equal((await db.property.findUniqueOrThrow({ where: { id: draft.id } })).ownerId, source.user.id);
  await service.accountStatus(...args(admin), source.user.id, {
    accountStatus: "DEACTIVATED", mode: "NORMAL", privateDraftDisposition: "REASSIGN",
    privateDraftTargetAgentId: other.user.id, privateDraftsEtag: detail.privateDrafts.etag,
  }, detail.etag);
  assert.equal((await db.property.findUniqueOrThrow({ where: { id: draft.id } })).ownerId, other.user.id);
  const emergencyOwner = await account("AGENT");
  const preserved = await db.property.create({ data: { ownerId: emergencyOwner.user.id, title: "Emergency private test" } });
  const emergencyDetail = await service.agent(...args(admin), emergencyOwner.user.id);
  await service.accountStatus(...args(admin), emergencyOwner.user.id, {
    accountStatus: "DEACTIVATED", mode: "EMERGENCY", reason: "Fictional security test",
  }, emergencyDetail.etag);
  assert.equal((await db.property.findUniqueOrThrow({ where: { id: preserved.id } })).ownerId, emergencyOwner.user.id);
  await assert.rejects(auth.authenticate(emergencyOwner.token), denied(401));
});

test("concurrent count-only recovery transfers private drafts once", async () => {
  const source = await account("AGENT");
  const draft = await db.property.create({ data: { ownerId: source.user.id, title: "Concurrency private test" } });
  const initial = await service.agent(...args(admin), source.user.id);
  await service.accountStatus(...args(admin), source.user.id, {
    accountStatus: "DEACTIVATED", mode: "NORMAL", privateDraftDisposition: "PRESERVE",
    privateDraftsEtag: initial.privateDrafts.etag,
  }, initial.etag);
  const snapshot = await service.agent(...args(admin), source.user.id);
  const attempts = await Promise.allSettled([
    service.recoverPrivateDrafts(...args(admin), source.user.id, { targetAgentId: other.user.id, privateDraftsEtag: snapshot.privateDrafts.etag }, snapshot.etag),
    service.recoverPrivateDrafts(...args(admin2), source.user.id, { targetAgentId: agent.user.id, privateDraftsEtag: snapshot.privateDrafts.etag }, snapshot.etag),
  ]);
  assert.equal(attempts.filter(item => item.status === "fulfilled").length, 1);
  assert(attempts.some(item => item.status === "rejected" && denied(412)(item.reason)));
  const current = await db.property.findUniqueOrThrow({ where: { id: draft.id } });
  assert([other.user.id, agent.user.id].includes(current.ownerId));
  assert.equal(await db.auditLog.count({ where: { propertyId: draft.id, action: "PROPERTY_REASSIGNED" } }), 1);
});


test("own profile is allowlisted, version checked, safely audited and cannot change email or role", async () => {
  const actor = await account("AGENT"), before = meEtag(actor.user);
  assert.equal((await request("/me", undefined, { method: "PATCH", body: JSON.stringify({ name: "Example" }) })).status, 401);
  for (const body of [{ email: "other@example.test" }, { role: "ADMINISTRATOR" }, { photoUrl: "https://evil.test/photo.jpg" }])
    await assert.rejects(profiles.update(...args(actor), body, before), denied("photoUrl" in body ? 422 : 400));
  await assert.rejects(profiles.update(...args(actor), { biography: "Example biography" }), denied(428));
  const attempts = await Promise.allSettled([profiles.update(...args(actor), { name: "Fictional profile name" }, before), profiles.update(...args(actor), { phone: "+2348000000022" }, before)]);
  assert.equal(attempts.filter(row => row.status === "fulfilled").length, 1); assert(attempts.some(row => row.status === "rejected" && denied(412)(row.reason)));
  const current = publicUser(await db.user.findUniqueOrThrow({ where: { id: actor.user.id } }));
  const response = await request("/me", actor, { method: "PATCH", headers: { "If-Match": meEtag(current) }, body: JSON.stringify({ biography: "Fictional biography" }) });
  assert.equal(response.status, 200); assert.equal((await response.json()).data.biography, "Fictional biography");
  const audits = await db.auditLog.findMany({ where: { affectedUserId: actor.user.id, action: "PROFILE_UPDATED" } });
  assert.equal(audits.length, 2); assert(!JSON.stringify(audits).includes("Fictional biography"));
});

test("profile photos validate actual bytes, persist only verified own assets and recover failed cleanup", async () => {
  const actor = await account("AGENT"), bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#123456" } }).png().toBuffer();
  await assert.rejects(profiles.photo(...args(actor), Buffer.from("corrupt"), meEtag(actor.user)), denied(422));
  await assert.rejects(profiles.photo(...args(actor), Buffer.alloc(5000001), meEtag(actor.user)), denied(413));
  const form = new FormData(); form.set("file", new Blob([new Uint8Array(bytes)], { type: "text/plain" }), "spoofed.txt");
  const response = await request("/me/photo/uploads", actor, { method: "POST", headers: { "Content-Type": "" }, body: form });
  assert.equal(response.status, 415);
  const authorization = await request("/me/photo/uploads", actor, {
    method: "POST",
    headers: { "If-Match": meEtag(actor.user) },
    body: JSON.stringify({ fileName: "portrait.png", byteSize: bytes.length, mimeType: "image/png" }),
  });
  assert.equal(authorization.status, 201);
  const intent = (await authorization.json()).data;
  await cloudinary.upload(intent.parameters.public_id, bytes);
  const upload = await request(`/me/photo/uploads/${intent.assetId}/verification`, actor, {
    method: "POST",
    headers: { "If-Match": meEtag(actor.user) },
    body: "{}",
  });
  assert.equal(upload.status, 200); const withPhoto = (await upload.json()).data;
  assert(withPhoto.photoUrl); assert(!("passwordHash" in withPhoto));
  const asset = await db.cloudinaryAsset.findUniqueOrThrow({ where: { profileForId: actor.user.id } });
  assert.equal(asset.propertyId, null); assert.equal(asset.uploadedById, actor.user.id); assert.match(asset.cloudinaryPublicId, /^profiles\//);
  const cleaner = new ImageService(db, cloudinary, key);
  await db.cloudinaryAsset.update({ where: { id: asset.id }, data: { deleteAfter: new Date(0) } });
  await cleaner.cleanup(); assert(cloudinary.assets.has(asset.cloudinaryPublicId));
  cloudinary.failInspect = true;
  try { await assert.rejects(profiles.photo(...args(actor), bytes, meEtag(withPhoto)), denied(503)); } finally { cloudinary.failInspect = false; }
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: actor.user.id } })).photoUrl, withPhoto.photoUrl);
  await profiles.update(...args(actor), { photoUrl: null }, meEtag(withPhoto));
  cloudinary.failDelete = true;
  try { assert((await cleaner.cleanup()).failed >= 1); } finally { cloudinary.failDelete = false; }
  await db.cloudinaryAsset.update({ where: { id: asset.id }, data: { deleteAfter: new Date(0) } });
  await cleaner.cleanup(); assert(!cloudinary.assets.has(asset.cloudinaryPublicId));
});

test("profile photo verification accepts EXIF-rotated JPEG dimensions", async () => {
  const actor=await account("AGENT");
  const landscape=await sharp({create:{width:120,height:80,channels:3,background:"#668899"}}).jpeg().toBuffer();
  const portrait=await sharp(landscape).withMetadata({orientation:6}).toBuffer();
  const updated=await profiles.photo(...args(actor),portrait,meEtag(actor.user));
  assert(updated.photoUrl);
  const asset=await db.cloudinaryAsset.findUniqueOrThrow({where:{profileForId:actor.user.id}});
  assert.deepEqual([asset.width,asset.height],[80,120]);
  assert.equal(asset.byteSize,portrait.length);
  assert.equal(asset.lifecycle,"READY");
});

test("profile photo verification retries a transient delivery timeout", async () => {
  const actor = await account("AGENT");
  const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#123456" } }).png().toBuffer();
  let attempts = 0;
  cloudinary.inspectHook = async () => { if (++attempts === 1) throw new DOMException("Timed out", "TimeoutError"); };
  try {
    const updated = await profiles.photo(...args(actor), bytes, meEtag(actor.user));
    assert(updated.photoUrl);
    assert.equal(attempts, 2);
    assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({ where: { profileForId: actor.user.id } })).lifecycle, "READY");
  } finally { cloudinary.inspectHook = undefined; }
});

test("timed-out profile upload recovers the same asset when Cloudinary stores it later", async () => {
  const actor = await account("AGENT"), bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#234567" } }).webp().toBuffer();
  const requestId = randomUUID(), diagnostics: Record<string, unknown>[] = [];
  let inspections = 0, uploadedId = "";
  const provider = {
    upload: async (publicId: string, sent: Buffer) => {
      uploadedId = publicId; cloudinary.assets.set(publicId, Buffer.from(sent));
      throw new CloudinaryUploadError("uncertain");
    },
    inspect: async (publicId: string) => {
      if (++inspections < 3) throw new ApiError(409, "UPLOAD_NOT_READY", "Upload is still being processed.");
      return cloudinary.inspect(publicId);
    },
    destroy: (publicId: string) => cloudinary.destroy(publicId),
  };
  const originalError = console.error;
  try {
    console.error = value => { diagnostics.push(JSON.parse(String(value)) as Record<string, unknown>); };
    const updated = await new ProfileService(db, provider).photo(...args(actor), bytes, meEtag(actor.user), requestId);
    assert(updated.photoUrl); assert.equal(inspections, 3);
    const asset = await db.cloudinaryAsset.findUniqueOrThrow({ where: { profileForId: actor.user.id } });
    assert.equal(asset.cloudinaryPublicId, uploadedId); assert.equal(asset.lifecycle, "READY");
    assert(diagnostics.some(entry => entry.event === "profile_photo_upload_uncertain" && entry.requestId === requestId && entry.assetId === asset.id && entry.stage === "upload" && typeof entry.elapsedMs === "number"));
    assert(diagnostics.some(entry => entry.event === "profile_photo_saved" && entry.assetId === asset.id && entry.stage === "save"));
  } finally { console.error = originalError; }
});

test("consecutive profile replacements retain only the latest attached photo", async () => {
  const actor = await account("AGENT");
  const firstBytes = await sharp({ create: { width: 7, height: 7, channels: 3, background: "#123456" } }).png().toBuffer();
  const secondBytes = await sharp({ create: { width: 9, height: 9, channels: 3, background: "#654321" } }).png().toBuffer();
  const first = await profiles.photo(...args(actor), firstBytes, meEtag(actor.user));
  const firstAsset = await db.cloudinaryAsset.findUniqueOrThrow({ where: { profileForId: actor.user.id } });
  const second = await profiles.photo(...args(actor), secondBytes, meEtag(first));
  const secondAsset = await db.cloudinaryAsset.findUniqueOrThrow({ where: { profileForId: actor.user.id } });
  assert.notEqual(first.photoUrl, second.photoUrl);
  assert.notEqual(firstAsset.id, secondAsset.id);
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({ where: { id: firstAsset.id } })).lifecycle, "DELETE_PENDING");
  assert.equal(secondAsset.lifecycle, "READY");
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: actor.user.id } })).photoUrl, second.photoUrl);
});

test("definitive rejection and uncertain failure preserve the current profile photo", async () => {
  const actor = await account("AGENT"), bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#345678" } }).png().toBuffer();
  const current = await profiles.photo(...args(actor), bytes, meEtag(actor.user));
  const oldAsset = await db.cloudinaryAsset.findUniqueOrThrow({ where: { profileForId: actor.user.id } });
  let inspections = 0;
  const rejected = new ProfileService(db, { upload: async () => { throw new CloudinaryUploadError("definitive"); },
    inspect: async () => { inspections++; return cloudinary.inspect(oldAsset.cloudinaryPublicId); }, destroy: id => cloudinary.destroy(id) });
  await assert.rejects(rejected.photo(...args(actor), bytes, meEtag(current)),
    (error: unknown) => error instanceof ApiError && error.code === "PROVIDER_REJECTED");
  assert.equal(inspections, 0);
  const failed = await db.cloudinaryAsset.findFirstOrThrow({ where: { uploadedById: actor.user.id, lastErrorCode: "PROFILE_UPLOAD_REJECTED" } });
  assert.equal(failed.lifecycle, "DELETE_PENDING"); assert(failed.deleteAfter && failed.deleteAfter <= new Date());
  const uncertain = new ProfileService(db, { upload: async () => { throw new CloudinaryUploadError("uncertain"); },
    inspect: async () => { throw new Error("Metadata service unavailable"); }, destroy: id => cloudinary.destroy(id) });
  await assert.rejects(uncertain.photo(...args(actor), bytes, meEtag(current)),
    (error: unknown) => error instanceof ApiError && error.code === "PROVIDER_UNAVAILABLE");
  const pending = await db.cloudinaryAsset.findFirstOrThrow({ where: { uploadedById: actor.user.id, lastErrorCode: "PROFILE_UPLOAD_UNCERTAIN" } });
  assert.equal(pending.lifecycle, "DELETE_PENDING"); assert(pending.deleteAfter && pending.deleteAfter > new Date(Date.now() + 23 * 3600_000));
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: actor.user.id } })).photoUrl, current.photoUrl);
  assert.equal((await db.cloudinaryAsset.findUniqueOrThrow({ where: { id: oldAsset.id } })).profileForId, actor.user.id);
});

test("photo completion rechecks sessions and stale profile state after external I/O", async () => {
  const actor = await account("AGENT"), bytes = await sharp({ create: { width: 1, height: 1, channels: 3, background: "#123456" } }).webp().toBuffer();
  cloudinary.uploadHook = async () => { await db.session.updateMany({ where: { userId: actor.user.id }, data: { revokedAt: new Date() } }); };
  try { await assert.rejects(profiles.photo(...args(actor), bytes, meEtag(actor.user)), denied(401)); } finally { cloudinary.uploadHook = undefined; }
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: actor.user.id } })).photoUrl, null);
  assert.equal(await db.cloudinaryAsset.count({ where: { uploadedById: actor.user.id, lifecycle: "DELETE_PENDING", profileForId: null } }), 1);
});

test("dashboard and private preview enforce current role/owner, bounded data and no indexing", async () => {
  const owner = await account("AGENT"), draft = await listing(owner), outsider = await account("AGENT");
  await db.property.update({ where: { id: draft.id }, data: { rejectionReason: "Fictional correction required" } });
  for (let index = 0; index < 7; index++) await db.inquiry.create({ data: { propertyId: draft.id, name: "Fictional visitor", phone: "+2348000000001", email: "visitor@example.test", message: "Fictional inquiry message", inquiryType: "GENERAL", consentAcceptedAt: new Date() } });
  const dashboard = await properties.dashboard(...args(owner));
  assert.equal(dashboard.countsByStatus.DRAFT, 1); assert.equal(dashboard.countsByStatus.CLOSED, 0); assert.equal(dashboard.rejectedCount, 1); assert.equal(dashboard.latestInquiries.length, 2);
  await assert.rejects(properties.dashboard(...args(admin)), denied(403));
  const dashboardResponse = await request("/agent/dashboard", owner);
  assert.equal(dashboardResponse.status, 200);
  assert.equal((await dashboardResponse.json()).data.latestInquiries.length, 2);
  assert.equal((await request("/agent/dashboard?ownerId=" + outsider.user.id, owner)).status, 400);
  const preview = await request("/properties/" + draft.id + "/preview", owner); assert.equal(preview.status, 200); assert.match(preview.headers.get("Cache-Control")!, /no-store/); assert.equal(preview.headers.get("X-Robots-Tag"), "noindex, nofollow");
  const result = (await preview.json()).data; assert.equal(result.isPreview, true); assert.equal(result.reference, draft.reference);
  assert(!JSON.stringify(result).match(/assetId|passwordHash|rejectionReason|ownerId|example.test/));
  await assert.rejects(properties.preview(...args(outsider), draft.id), denied(404));
  await properties.reassign(...args(admin), draft.id, { ownerId: outsider.user.id }, (await properties.adminRead(...args(admin), draft.id)).etag);
  await assert.rejects(properties.preview(...args(owner), draft.id), denied(404)); assert.equal((await properties.dashboard(...args(owner))).latestInquiries.length, 0);
  await db.property.update({ where: { id: draft.id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
  await assert.rejects(properties.preview(...args(outsider), draft.id), denied(404)); assert.equal((await properties.preview(...args(admin), draft.id)).status, "ARCHIVED");
});

test("image cleanup claims prevent overlapping sends and fence stale completions after interruption", async () => {
  const provider = new MockCloudinary(), owner = await account("AGENT"), now = Date.now(); let clock = now;
  const cleaner = new ImageService(db, provider, key, () => new Date(clock));
  const asset = await db.cloudinaryAsset.create({ data: { uploadedById: owner.user.id, cloudinaryPublicId: "profiles/cleanup/" + randomUUID(), lifecycle: "DELETE_PENDING", declaredMimeType: "image/png", declaredByteSize: 1, createdAt: new Date(now - 86400000), authorizedUntil: new Date(now - 86400000 + 600000), deleteAfter: new Date(now - 1) } });
  let entered!: () => void, release!: () => void; const started = new Promise<void>(resolve => { entered = resolve; }), gate = new Promise<void>(resolve => { release = resolve; }); let calls = 0;
  provider.destroy = async publicId => { if (publicId !== asset.cloudinaryPublicId) return; calls++; if (calls === 1) { entered(); await gate; throw new Error("Stale cleanup failure"); } };
  const first = cleaner.cleanup(100); await started;
  await cleaner.cleanup(100); assert.equal(calls, 1);
  clock += 120001; await cleaner.cleanup(100); assert.equal(calls, 2);
  release(); await first;
  const current = await db.cloudinaryAsset.findUniqueOrThrow({ where: { id: asset.id } }); assert.equal(current.lifecycle, "DELETED"); assert.equal(current.lastErrorCode, null); assert.equal(current.cleanupToken, null);
});

test("invitation mutations reject a session revoked after middleware authentication", async () => {
  const actor = await account("ADMINISTRATOR");
  await db.session.updateMany({ where: { userId: actor.user.id }, data: { revokedAt: new Date() } });
  await assert.rejects(auth.createAgent(actor.user.id, { name: "Fictional agent", email: randomUUID() + "@example.test", phone: "+2348000000099" }, actor.token), denied(401));
});


test("authorization checks expiry after waiting for the user lock", async () => {
  const actor = await account("ADMINISTRATOR"); let clock = Date.now();
  await db.session.updateMany({ where: { userId: actor.user.id }, data: { idleExpiresAt: new Date(clock + 1000) } });
  let locked!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { locked = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  const holder = db.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.user.id}::uuid FOR UPDATE`; locked(); await gate; });
  await entered;
  const attempt = new AdministrationService(db, () => new Date(clock)).settings(...args(actor));
  const rejected = assert.rejects(attempt, denied(401));
  try { await new Promise(resolve => setTimeout(resolve, 50)); clock += 2000; }
  finally { release(); await holder; }
  await rejected;
});
