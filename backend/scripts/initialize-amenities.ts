import "dotenv/config";
import { prisma } from "../src/db/prisma.js";
import { initializeAmenities } from "../src/admin/amenity-initialization.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";

try {
  const args = process.argv.slice(2);
  if (args.length < 1 || args[0] !== "--apply" || args.length > 2 || (args.length === 2 && args[1] !== "--remote"))
    throw new Error("Pass --apply for local initialization; add --remote only for an explicitly chosen remote environment.");
  if (!args.includes("--remote")) await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  const result = await initializeAmenities(prisma);
  console.log(`Initial FRS amenities: ${result.created.length} created, ${result.preserved.length} preserved.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Amenity initialization failed.");
  process.exitCode = 1;
} finally { await prisma.$disconnect(); }
