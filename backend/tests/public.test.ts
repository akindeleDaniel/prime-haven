import "dotenv/config";
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { prisma, createDatabaseClient } from "../src/db/prisma.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";
import { PublicDiscoveryService } from "../src/public/service.js";
import { parseSearch } from "../src/public/validation.js";
import { ApiError } from "../src/http/errors.js";
import { createApp } from "../src/app.js";
import { createRateLimiter } from "../src/auth/middleware.js";
import type { Prisma } from "../src/generated/prisma/client.js";

const schema = `discovery_test_${randomBytes(8).toString("hex")}`;
const key = randomBytes(32).toString("hex"), origin = "https://prime-haven.test";
let db: ReturnType<typeof createDatabaseClient>, service: PublicDiscoveryService, server: Server, api: string, ownerId: string;
let created = false;
const ids: string[] = [];
const amenities: string[] = [];
const denied = (status: number) => (error: unknown) => error instanceof ApiError && error.status === status;
async function property(data: Partial<Prisma.PropertyUncheckedCreateInput> = {}) {
  const id = randomUUID(), now = new Date();
  const row = await db.property.create({ data: {
    id, ownerId, status: "PUBLISHED", title: "Fictional bright family residence", description: "Fictional residence with spacious rooms and an open courtyard for discovery testing only.",
    purpose: "FOR_SALE", propertyType: "HOUSE", priceNaira: 1000000n, state: "Lagos", city: "Ikeja", neighbourhood: "Discovery District",
    exactAddress: "PRIVATE-HIDDEN-ADDRESS-123", showExactAddress: false, bedrooms: 3, bathrooms: 2, toilets: 3, furnishing: "UNFURNISHED", parkingSpaces: 1,
    slug: `fictional-home-${id}`, publishedAt: new Date("2026-01-01T00:00:00Z"), ...data,
  } });
  for (let position = 1; position <= 3; position++) {
    const assetId = randomUUID();
    await db.cloudinaryAsset.create({ data: { id: assetId, propertyId: id, uploadedById: ownerId, cloudinaryPublicId: `properties/${id}/${assetId}`,
      lifecycle: "READY", declaredMimeType: "image/png", declaredByteSize: 200, authorizedUntil: new Date(now.getTime() + 600000), createdAt: now,
      uploadStartedAt: now, uploadedAt: now, contentHash: "a".repeat(64), deliveryUrl: `https://res.cloudinary.com/test/image/upload/v1/properties/${id}/${assetId}.png`,
      mimeType: "image/png", format: "png", byteSize: 200, width: 4, height: 3, verifiedAt: now,
      image: { create: { propertyId: id, position, isCover: position === 1, caption: "Front elevation of fictional property", altText: "Entrance and windows of fictional property" } } } });
  }
  return row;
}
before(async () => {
  const url = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  assert.match(schema, /^discovery_test_[a-f0-9]{16}$/);
  await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); created = true;
  url.searchParams.set("schema", schema); db = createDatabaseClient(url.toString());
  for (const migration of (await readdir("prisma/migrations")).filter(name => /^\d/.test(name)).sort()) {
    const sql = await readFile(`prisma/migrations/${migration}/migration.sql`, "utf8");
    for (const statement of sql.split(";").filter(value => value.trim())) await db.$executeRawUnsafe(statement);
  }
  const owner = await db.user.create({ data: { name: "Fictional public agent", email: "private-email@example.test", phone: "+2348000000001",
    passwordHash: "$2b$12$" + "a".repeat(53), passwordActivatedAt: new Date(), role: "AGENT", biography: "Fictional agent biography" } });
  ownerId = owner.id;
  for (const name of ["Active amenity", "Second amenity", "Inactive retained amenity", "Private inactive amenity"]) amenities.push((await db.amenity.create({ data: { name, isActive: !name.includes("Inactive") && !name.includes("inactive") } })).id);
  for (let i = 0; i < 20; i++) {
    const row = await property({ title: `Fictional discovery home ${i}`, priceNaira: BigInt((i + 1) * 1000000),
      publishedAt: new Date(Date.UTC(2026, 0, i + 1)), status: i % 2 ? "UNDER_OFFER" : "PUBLISHED", featured: i < 6, featuredAt: i < 6 ? new Date() : null,
      ...(i === 0 ? { verified: true, verifiedById: ownerId, verifiedAt: new Date(), purpose: "FOR_RENT", rentPeriod: "PER_MONTH" } : {}),
    });
    ids.push(row.id);
    if (i < 2) await db.propertyAmenity.create({ data: { propertyId: row.id, amenityId: amenities[0] } });
    if (i === 0) await db.propertyAmenity.createMany({ data: [amenities[1], amenities[2]].map(amenityId => ({ propertyId: row.id, amenityId })) });
  }
  service = new PublicDiscoveryService(db);
  server = createServer(createApp({ appOrigin: origin, bffSharedSecret: key }, undefined, undefined, undefined, service,
    undefined, undefined, undefined, createRateLimiter(db, key)));
  server.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert(address && typeof address !== "string");
  api = `http://127.0.0.1:${address.port}/api/v1/public`;
}, { timeout: 60000 });
after(async () => {
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  await db?.$disconnect();
  if (created && /^discovery_test_[a-f0-9]{16}$/.test(schema)) await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await prisma.$disconnect();
});
const query = (value: Record<string, string>) => new URLSearchParams(value);
const request = (path: string, options: RequestInit = {}) => fetch(api + path, { ...options, headers: { "X-BFF-Key": key, ...options.headers } });

test("public query validation bounds values and rejects unknown, repeated and malformed filters", () => {
  for (const params of ["page=0", "page=1000001", "pageSize=50", "sort=title", "ownerId=" + ownerId, "state=Unknown", "purpose=sale", "minBedrooms=21",
    "minBathrooms=-1", "minPriceNaira=abc", "maxPriceNaira=9223372036854775808", "minPriceNaira=2&maxPriceNaira=1", "verifiedOnly=1", "id=not-uuid", "q=", "q=" + "x".repeat(121)])
    assert.throws(() => parseSearch(new URLSearchParams(params)), denied(params.startsWith("ownerId") ? 400 : 422));
  assert.throws(() => parseSearch(new URLSearchParams("page=1&page=2")), denied(400));
  assert.throws(() => parseSearch(new URLSearchParams("__proto__=ignored")), denied(400));
  assert.throws(() => parseSearch(new URLSearchParams(Array.from({ length: 51 }, () => ["id", randomUUID()]))), denied(422));
  assert.throws(() => parseSearch(new URLSearchParams({ q: "x".repeat(8193) })), denied(400));
  assert.equal(parseSearch(new URLSearchParams(`id=${ids[0]}&id=${ids[0]}`)).id!.length, 1);
});
test("search uses stable original publication/price ordering and bounded pages with matching counts", async () => {
  const first = await service.search(new URLSearchParams()), second = await service.search(query({ page: "2" }));
  assert.equal(first.data.length, 12); assert.equal(second.data.length, 8); assert.equal(first.pagination.total, 20); assert.equal(first.pagination.totalPages, 2);
  assert.deepEqual([...first.data, ...second.data].map(row => row.id), [...ids].reverse());
  assert.equal((await service.search(query({ page: "3" }))).data.length, 0);
  assert.deepEqual((await service.search(query({ sort: "price_asc" }))).data.map(row => row.id), ids.slice(0, 12));
  assert.deepEqual((await service.search(query({ sort: "price_desc" }))).data.map(row => row.id), ids.slice(8).reverse());
  await db.property.update({ where: { id: ids[1] }, data: { priceNaira: 1000000n, publishedAt: new Date("2026-01-01T00:00:00Z") } });
  const tied = await service.search(query({ sort: "price_asc" }));
  assert.deepEqual(tied.data.slice(0, 2).map(row => row.id), ids.slice(0, 2).sort().reverse());
  await db.property.update({ where: { id: ids[1] }, data: { priceNaira: 2000000n, publishedAt: new Date("2026-01-02T00:00:00Z") } });
});
test("search combines purpose/type/state/location/prices/counts/verification and all selected amenities", async () => {
  const filtered = await service.search(query({ purpose: "FOR_RENT", propertyType: "HOUSE", state: "Lagos", location: "IKEJA", minPriceNaira: "1000000", maxPriceNaira: "1000000", minBedrooms: "3", minBathrooms: "2", verifiedOnly: "true", q: "DISCOVERY HOME 0" }));
  assert.deepEqual(filtered.data.map(row => row.id), [ids[0]]);
  assert.equal((await service.search(query({ minBedrooms: "4" }))).pagination.total, 0);
  assert.equal((await service.search(query({ state: "Ogun" }))).pagination.total, 0);
  const selected = new URLSearchParams([["amenityId", amenities[0]], ["amenityId", amenities[1]], ["amenityId", amenities[2]]]);
  assert.deepEqual((await service.search(selected)).data.map(row => row.id), [ids[0]]);
  assert.equal((await service.search(query({ amenityId: randomUUID() }))).pagination.total, 0);
  const idFilter = new URLSearchParams([["id", ids[0]], ["id", ids[1]], ["id", randomUUID()]]);
  assert.equal((await service.search(idFilter)).pagination.total, 2);
});
test("keyword and location searches treat wildcard and SQL-like text literally", async () => {
  const row = await property({ title: "Literal 100%_home marker", city: "Literal_%City", description: "A fictional backslash \\ marker and safe literal punctuation to exercise search escaping." });
  for (const q of ["100%_home", "\\ marker"]) assert.deepEqual((await service.search(query({ q }))).data.map(item => item.id), [row.id]);
  assert.deepEqual((await service.search(query({ location: "_%City" }))).data.map(item => item.id), [row.id]);
  for (const q of ["%", "_", "' OR 1=1 --"]) {
    const result = await service.search(query({ q })); assert.equal(result.pagination.total, q === "' OR 1=1 --" ? 0 : 1);
  }
  await db.property.update({ where: { id: row.id }, data: { status: "DRAFT" } });
});
test("featured discovery returns zero to six eligible cards and never increases search page size", async () => {
  const featured = await service.search(query({ featuredOnly: "true" })); assert.equal(featured.data.length, 6); assert.equal(featured.pagination.total, 6);
  assert.deepEqual(featured.data.map(row => row.id), ids.slice(0, 6).reverse());
  assert(featured.data.every(row => row.featured)); assert.equal((await service.search(query({ featuredOnly: "true", page: "2" }))).data.length, 0);
  // Defensive read cap also holds if out-of-band maintenance violates the future badge writer invariant.
  await db.property.update({ where: { id: ids[6] }, data: { featured: true, featuredAt: new Date() } });
  assert.equal((await service.search(query({ featuredOnly: "true" }))).data.length, 6);
  await db.property.updateMany({ where: { featured: true }, data: { featured: false, featuredAt: null } });
  assert.equal((await service.search(query({ featuredOnly: "true" }))).data.length, 0);
  await db.property.updateMany({ where: { id: { in: ids.slice(0, 6) } }, data: { featured: true, featuredAt: new Date() } });
});
test("unavailable selected properties disappear from public featured discovery", async () => {
  const id = ids[0]!;
  await db.property.update({ where: { id }, data: { status: "CLOSED", featured: false, featuredAt: null } });
  assert(!(await service.search(query({ featuredOnly: "true" }))).data.some(row => row.id === id));
  await db.property.update({ where: { id }, data: { status: "PUBLISHED", featured: true, featuredAt: new Date() } });
});
test("public projections omit hidden addresses, internal image IDs and agent security information", async () => {
  const row = await db.property.findUniqueOrThrow({ where: { id: ids[0] } });
  const detail = await service.detail(row.slug); assert("agent" in detail);
  assert.equal(detail.agent.name, "Fictional public agent"); assert.equal(detail.images.length, 3);
  assert.equal(detail.conceptNotice, "Concept project: listings are fictional"); assert(!("exactAddress" in detail));
  for (const value of [detail, await service.search(new URLSearchParams()), await service.similar(row.slug), await service.sitemap(new URLSearchParams())]) {
    const serialized = JSON.stringify(value);
    for (const secret of ["PRIVATE-HIDDEN-ADDRESS", "private-email", "ownerId", "passwordHash", "assetId", "cloudinaryPublicId", "rejectionReason", "verifiedById", "submittedAt", "tokenHash"])
      assert(!serialized.includes(secret), secret);
  }
  await db.property.update({ where: { id: row.id }, data: { showExactAddress: true } });
  assert.equal((await service.detail(row.slug) as { exactAddress?: string }).exactAddress, row.exactAddress);
  await db.property.update({ where: { id: row.id }, data: { showExactAddress: false } });
});
test("visibility is consistent for search IDs, featured, detail, similar and sitemap across every private status", async () => {
  const row = await property();
  for (const status of ["DRAFT", "PENDING_REVIEW", "CLOSED", "ARCHIVED"] as const) {
    await db.property.update({ where: { id: row.id }, data: { status, archivedAt: status === "ARCHIVED" ? new Date() : null,
      submittedAt: status === "PENDING_REVIEW" ? new Date() : null, title: "PRIVATE pending edited title" } });
    assert.deepEqual(await service.detail(row.slug), { availability: "UNAVAILABLE", noindex: true, message: "This property is unavailable." });
    assert.equal((await service.search(query({ id: row.id }))).pagination.total, 0); assert.deepEqual(await service.similar(row.slug), []);
    assert(!(await service.sitemap(query({ pageSize: "50" }))).data.some(item => item.slug === row.slug));
    const response = await request(`/properties/${row.slug}`); assert.equal(response.status, 200); assert.match(response.headers.get("x-robots-tag")!, /noindex/);
  }
  const draft = await db.property.create({ data: { ownerId, title: "PRIVATE never-published property" } });
  await assert.rejects(service.detail(draft.id), denied(404)); await assert.rejects(service.detail("unknown-property"), denied(404));
  await assert.rejects(service.similar(draft.id), denied(404));
  for (const change of [{ accountStatus: "DEACTIVATED" as const, deactivatedAt: new Date() }, { role: "ADMINISTRATOR" as const }, { passwordActivatedAt: null, passwordHash: null }]) {
    await db.user.update({ where: { id: ownerId }, data: change });
    assert.equal((await service.search(new URLSearchParams())).pagination.total, 0);
    assert.equal((await service.search(query({ featuredOnly: "true" }))).pagination.total, 0);
    assert.equal((await service.sitemap(new URLSearchParams())).pagination.total, 0);
    const source = await db.property.findUniqueOrThrow({ where: { id: ids[0] } });
    assert("availability" in await service.detail(source.slug)); assert.deepEqual(await service.similar(source.slug), []);
    await db.user.update({ where: { id: ownerId }, data: { accountStatus: "ACTIVE", deactivatedAt: null, role: "AGENT", passwordActivatedAt: new Date(), passwordHash: "$2b$12$" + "a".repeat(53) } });
  }
});
test("supporting similar, amenity labels, sitemap and settings queries stay bounded and safe", async () => {
  const source = await db.property.findUniqueOrThrow({ where: { id: ids[0] } });
  const similar = await service.similar(source.slug); assert.equal(similar.length, 4); assert(!similar.some(row => row.id === source.id));
  assert(similar.every(row => row.propertyType === source.propertyType && row.city === source.city));
  const labels = await service.amenities(new URLSearchParams()); assert(labels.data.some(row => row.id === amenities[2])); assert(!labels.data.some(row => row.id === amenities[3]));
  const map = await service.sitemap(query({ pageSize: "2" })); assert.equal(map.data.length, 2); assert.deepEqual(map.data.map(row => row.slug), [...map.data.map(row => row.slug)].sort());
  await assert.rejects(service.settings(), denied(503));
  await db.siteSettings.create({ data: { contactEmail: "fictional@example.test", phone: "+2348000000002", whatsappNumber: "+2348000000002", address: "Fictional agency address", updatedById: ownerId,
    socialLinks: [{ label: "Website", url: "https://example.test" }] } });
  const settings = await service.settings(); assert(!("updatedById" in settings)); assert.equal(settings.socialLinks.length, 1); assert.equal(settings.featuredPropertyCount, 6);
  await db.siteSettings.update({ where: { id: 1 }, data: { socialLinks: [{ label: "Unsafe", url: "javascript:alert(1)" }] } });
  await assert.rejects(service.settings(), denied(503));
  await db.siteSettings.delete({ where: { id: 1 } });
});
test("view counts increment atomically and reject private properties, spoofed totals and untrusted transport", async () => {
  const source = await db.property.findUniqueOrThrow({ where: { id: ids[0] } });
  await Promise.all(Array.from({ length: 10 }, () => service.incrementViews(source.slug)));
  assert.equal((await service.detail(source.slug) as { viewCount: string }).viewCount, "10");
  const path = `/properties/${source.slug}/views`;
  assert.equal((await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 403);
  const headers = { "Content-Type": "application/json", Origin: origin, "X-Prime-Haven-CSRF": "1" };
  assert.equal((await request(path, { method: "POST", headers, body: JSON.stringify({ viewCount: "100" }) })).status, 400);
  assert.equal((await request(path, { method: "POST", headers, body: "{}" })).status, 200);
  await db.property.update({ where: { id: source.id }, data: { status: "DRAFT", featured: false, featuredAt: null } });
  await assert.rejects(service.incrementViews(source.slug), denied(404));
  await db.property.update({ where: { id: source.id }, data: { status: "PUBLISHED" } });
  assert.equal((await fetch(api + "/properties")).status, 403);
  assert.equal((await request("/properties?status=DRAFT")).status, 400);
  assert.equal((await request("/properties?pageSize=100")).status, 422);
  const publicResponse = await request(`/properties/${source.slug}`); assert.equal(publicResponse.status, 200); assert.match(publicResponse.headers.get("cache-control")!, /no-store/);
});


test("public land/commercial projections omit inapplicable fields and preserve exact large prices and decimals", async () => {
  const land = await property({ propertyType: "LAND", bedrooms: null, bathrooms: null, toilets: null, furnishing: null, parkingSpaces: null,
    plotSizeSqm: "1234.56", titleDocumentType: "Fictional title description", priceNaira: 9223372036854775807n });
  const detail = await service.detail(land.slug); assert("agent" in detail);
  assert.equal(detail.priceNaira, "9223372036854775807"); assert.equal(detail.titleDocumentType, "Fictional title description");
  assert(!("bedrooms" in detail)); assert(!("floorAreaSqm" in detail)); assert.equal((detail as { plotSizeSqm?: string }).plotSizeSqm, "1234.56");
  assert.equal((await service.search(query({ id: land.id, minPriceNaira: "9223372036854775807", maxPriceNaira: "9223372036854775807" }))).data[0].priceNaira, "9223372036854775807");
  assert.equal((await service.search(query({ id: land.id, minBedrooms: "0" }))).pagination.total, 0);
  const commercial = await property({ propertyType: "COMMERCIAL", bedrooms: null, bathrooms: null, toilets: null, furnishing: null, floorAreaSqm: "55.25" });
  const office = await service.detail(commercial.slug); assert("agent" in office);
  assert(!("bedrooms" in office)); assert(!("plotSizeSqm" in office)); assert(!("titleDocumentType" in office));
  assert.equal((office as { floorAreaSqm?: string }).floorAreaSqm, "55.25");
});
