import type { PrismaClient } from "../generated/prisma/client.js";

/** Original FRS catalogue. Existing names, including inactive ones, remain untouched. */
export const initialAmenities = [
  "Water supply", "Prepaid meter", "Gated estate", "Perimeter fence", "Security",
  "Borehole", "Generator", "Air conditioning", "Swimming pool", "Gym",
  "CCTV", "Parking", "Boys' quarters", "Fitted kitchen", "Serviced property",
] as const;

export async function initializeAmenities(db: PrismaClient) {
  return db.$transaction(async (tx) => {
    // Share the administrator catalogue lock so concurrent edits cannot create duplicates.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(706004::bigint)`;
    const created: string[] = [];
    const preserved: string[] = [];
    for (const name of initialAmenities) {
      const existing = await tx.amenity.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
      if (existing) {
        preserved.push(name);
        continue;
      }
      const row = await tx.amenity.create({ data: { name } });
      await tx.auditLog.create({ data: { action: "AMENITY_CREATED", subjectType: "AMENITY", subjectReference: row.id, summary: "Initial FRS amenity created." } });
      created.push(name);
    }
    return { created, preserved };
  });
}
