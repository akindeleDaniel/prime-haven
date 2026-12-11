import "dotenv/config";
import { prisma } from "../src/db/prisma.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";
import { initializeFictionalSettings } from "../src/admin/settings.js";

try {
  const url = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  if ((url.searchParams.get("schema") ?? "public") !== "public")
    throw new Error("Local settings initialization requires public development schema.");
  const result = await initializeFictionalSettings(prisma, "local");
  console.log(result.created ? "Fictional local website settings initialized. Contact details are non-operational examples." : "Existing website settings preserved.");
} catch {
  console.error("Local settings initialization refused or failed; no existing configuration was replaced.");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
