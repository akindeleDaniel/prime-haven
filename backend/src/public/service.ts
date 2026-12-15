import type { Prisma, PrismaClient, NigerianState } from "../generated/prisma/client.js";
import { ApiError } from "../http/errors.js";
import { residential } from "../properties/validation.js";
import { parseSearch, parsePage, parseSlug, settingsSchema } from "./validation.js";

export const publicVisibility = (): Prisma.PropertyWhereInput => ({
  status: { in: ["PUBLISHED", "UNDER_OFFER"] }, slug: { not: null }, publishedAt: { not: null },
  owner: { role: "AGENT", accountStatus: "ACTIVE", passwordActivatedAt: { not: null }, passwordHash: { not: null } },
});

const imageSelect = {
  id: true, position: true, isCover: true, caption: true, altText: true,
  asset: { select: { deliveryUrl: true, width: true, height: true } }
} as const;

const cardSelect = {
  id: true, reference: true, slug: true, title: true, purpose: true, propertyType: true, priceNaira: true, rentPeriod: true,
  negotiable: true, state: true, city: true, neighbourhood: true, bedrooms: true, bathrooms: true, toilets: true,
  furnishing: true, parkingSpaces: true, floorAreaSqm: true, plotSizeSqm: true, status: true, verified: true, featured: true, publishedAt: true,
  images: { where: { isCover: true }, select: imageSelect, take: 1 },
} as const satisfies Prisma.PropertySelect;

const detailSelect = {
  ...cardSelect, description: true, titleDocumentType: true, exactAddress: true, showExactAddress: true,
  images: { select: imageSelect, orderBy: { position: "asc" }, take: 15 },
  amenities: { select: { amenity: { select: { id: true, name: true, iconKey: true } } }, orderBy: { amenityId: "asc" } },
  owner: { select: { name: true, phone: true, photoUrl: true, biography: true } },
  views: { select: { viewCount: true } },
} as const satisfies Prisma.PropertySelect;

type CardRow = Prisma.PropertyGetPayload<{
  select: typeof cardSelect;
}>;

type ImageRow = CardRow["images"][number];

const image = (row: ImageRow) => ({
  id: row.id, url: row.asset.deliveryUrl, width: row.asset.width, height: row.asset.height,
  position: row.position, isCover: row.isCover, caption: row.caption, altText: row.altText
});

function card(row: CardRow) {
  return {
    id: row.id, reference: row.reference, slug: row.slug, title: row.title, purpose: row.purpose,
    propertyType: row.propertyType, priceNaira: row.priceNaira!.toString(), rentPeriod: row.rentPeriod,
    negotiable: row.negotiable, state: row.state!.replaceAll("_", " "), city: row.city, neighbourhood: row.neighbourhood,
    ...(residential.includes(row.propertyType!) ? {
      bedrooms: row.bedrooms, bathrooms: row.bathrooms, toilets: row.toilets,
      furnishing: row.furnishing, parkingSpaces: row.parkingSpaces, floorAreaSqm: row.floorAreaSqm?.toString() ?? null
    }
      : row.propertyType === "LAND" ? { plotSizeSqm: row.plotSizeSqm!.toString() }
        : { parkingSpaces: row.parkingSpaces, floorAreaSqm: row.floorAreaSqm!.toString() }),
    status: row.status, verified: row.verified, featured: row.featured, publishedAt: row.publishedAt,
    coverImage: image(row.images.find(item => item.isCover)!)
  };
}

const pagination = (page: number, pageSize: number, total: number) => ({ page, pageSize, total, totalPages: Math.ceil(total / pageSize) });

const snapshot = { isolationLevel: "RepeatableRead" as const, timeout: 15000 };

const notFound = () => new ApiError(404, "NOT_FOUND", "Property not found.");

// Prisma's contains/ILIKE treats %, _ and backslash as patterns unless escaped.
const literal = (value: string) => value.replace(/[\\%_]/g, "\\$&");

const newest: Prisma.PropertyOrderByWithRelationInput[] = [{ publishedAt: "desc" }, { id: "desc" }];

export class PublicDiscoveryService {
  constructor(private db: PrismaClient) { }

  async search(params: URLSearchParams) {
    const query = parseSearch(params), featured = query.featuredOnly === "true";
    const filters: Prisma.PropertyWhereInput[] = [publicVisibility()];
    if (query.purpose)
      filters.push({ purpose: query.purpose });
    if (query.propertyType)
      filters.push({ propertyType: query.propertyType });
    if (query.state)
      filters.push({ state: query.state.replaceAll(" ", "_") as NigerianState });
    if (query.id)
      filters.push({ id: { in: query.id } });
    if (query.verifiedOnly === "true")
      filters.push({ verified: true });
    if (featured)
      filters.push({ featured: true });
    if (query.minPriceNaira || query.maxPriceNaira)
      filters.push({
        priceNaira: {
          ...(query.minPriceNaira ? { gte: BigInt(query.minPriceNaira) } : {}), ...(query.maxPriceNaira ? { lte: BigInt(query.maxPriceNaira) } : {})
        }
      });
    if (query.minBedrooms !== undefined)
      filters.push({ bedrooms: { gte: query.minBedrooms } });
    if (query.minBathrooms !== undefined)
      filters.push({ bathrooms: { gte: query.minBathrooms } });
    if (query.location)
      filters.push({ OR: ["city", "neighbourhood"].map(field => ({ [field]: { contains: literal(query.location!), mode: "insensitive" } })) });
    if (query.q)
      filters.push({ OR: ["title", "description", "neighbourhood"].map(field => ({ [field]: { contains: literal(query.q!), mode: "insensitive" } })) });
    for (const id of query.amenityId ?? [])
      filters.push({ amenities: { some: { amenityId: id } } });
    const where: Prisma.PropertyWhereInput = { AND: filters };
    const orderBy: Prisma.PropertyOrderByWithRelationInput[] = query.sort === "newest" ? newest : [{ priceNaira: query.sort === "price_asc" ? "asc" : "desc" }, { id: "desc" }];
    return this.db.$transaction(async (tx) => {
      const rows = await tx.property.findMany({ where, select: cardSelect, orderBy, skip: (query.page - 1) * 12, take: featured ? 6 : 12 });
      const count = await tx.property.count({ where });
      return { data: rows.map(card), pagination: pagination(query.page, 12, featured ? Math.min(count, 6) : count) };
    }, snapshot);
  }

  async detail(input: unknown) {
    const slug = parseSlug(input);
    return this.db.$transaction(async (tx) => {
      const row = await tx.property.findFirst({ where: { AND: [publicVisibility(), { slug }] }, select: detailSelect });
      if (!row) {
        const history = await tx.property.findUnique({ where: { slug }, select: { publishedAt: true } });
        if (!history?.publishedAt)
          throw notFound();
        return { availability: "UNAVAILABLE" as const, noindex: true as const, message: "This property is unavailable." };
      }
      return {
        ...card(row), description: row.description, images: row.images.map(image), amenities: row.amenities.map(item => item.amenity),
        ...(row.propertyType === "LAND" ? { titleDocumentType: row.titleDocumentType } : {}),
        ...(row.showExactAddress ? { exactAddress: row.exactAddress } : {}), agent: row.owner,
        viewCount: row.views?.viewCount.toString() ?? "0", conceptNotice: "Concept project: listings are fictional"
      };
    }, snapshot);
  }

  async similar(input: unknown) {
    const slug = parseSlug(input);
    return this.db.$transaction(async (tx) => {
      const source = await tx.property.findFirst({ where: { AND: [publicVisibility(), { slug }] }, select: { id: true, city: true, propertyType: true } });
      if (!source) {
        const history = await tx.property.findUnique({ where: { slug }, select: { publishedAt: true } });
        if (!history?.publishedAt)
          throw notFound();
        return [];
      }
      const rows = await tx.property.findMany({
        where: {
          AND: [publicVisibility(), {
            id: { not: source.id }, propertyType: source.propertyType,
            city: { equals: source.city!, mode: "insensitive" }
          }]
        }, select: cardSelect, orderBy: newest, take: 4
      });
      return rows.map(card);
    }, snapshot);
  }

  async amenities(params: URLSearchParams) {
    const { page, pageSize } = parsePage(params);
    const where: Prisma.AmenityWhereInput = { OR: [{ isActive: true }, { properties: { some: { property: publicVisibility() } } }] };
    return this.db.$transaction(async (tx) => {
      const data = await tx.amenity.findMany({
        where, select: { id: true, name: true, iconKey: true, isActive: true },
        orderBy: [{ name: "asc" }, { id: "asc" }], take: pageSize, skip: (page - 1) * pageSize
      });
      const total = await tx.amenity.count({ where });
      return { data, pagination: pagination(page, pageSize, total) };
    }, snapshot);
  }

  async sitemap(params: URLSearchParams) {
    const { page, pageSize } = parsePage(params), where = publicVisibility();
    return this.db.$transaction(async (tx) => {
      const data = await tx.property.findMany({
        where, select: { slug: true, updatedAt: true },
        orderBy: [{ slug: "asc" }, { id: "asc" }], take: pageSize, skip: (page - 1) * pageSize
      });
      const total = await tx.property.count({ where });
      return { data, pagination: pagination(page, pageSize, total) };
    }, snapshot);
  }

  async settings() {
    const row = await this.db.siteSettings.findUnique({
      where: { id: 1 }, select: {
        contactEmail: true, phone: true, featuredPropertyCount: true,
        whatsappNumber: true, address: true, socialLinks: true, updatedAt: true
      }
    });
    const parsed = settingsSchema.safeParse(row && {
      contactEmail: row.contactEmail, phone: row.phone, whatsappNumber: row.whatsappNumber, featuredPropertyCount: row.featuredPropertyCount,
      address: row.address, socialLinks: row.socialLinks ?? []
    });
    if (!row || !parsed.success)
      throw new ApiError(503, "SETTINGS_UNAVAILABLE", "Website settings are unavailable.");
    return { ...parsed.data, updatedAt: row.updatedAt };
  }

  async incrementViews(input: unknown) {
    const slug = parseSlug(input);
    return this.db.$transaction(async (tx) => {
      const initial = await tx.property.findUnique({ where: { slug }, select: { id: true, ownerId: true } });
      if (!initial)
        throw notFound();
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${initial.ownerId}::uuid FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${initial.id}::uuid FOR UPDATE`;
      const row = await tx.property.findFirst({ where: { AND: [publicVisibility(), { id: initial.id, ownerId: initial.ownerId }] }, select: { id: true } });
      if (!row)
        throw notFound();
      const counter = await tx.propertyViewAggregate.upsert({ where: { propertyId: row.id }, create: { propertyId: row.id, viewCount: 1n }, update: { viewCount: { increment: 1 } } });
      return { viewCount: counter.viewCount.toString() };
    }, { maxWait: 15000, timeout: 15000 });
  }
}
