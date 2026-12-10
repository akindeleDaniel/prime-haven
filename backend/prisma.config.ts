import "dotenv/config";
import { defineConfig, env } from "prisma/config";

const directDatabaseUrl = process.env.DIRECT_DATABASE_URL;
let validDirectUrl = false;
try {
  if (directDatabaseUrl) {
    const url = new URL(directDatabaseUrl);
    validDirectUrl = ["postgres:", "postgresql:"].includes(url.protocol) && !url.hostname.includes("-pooler") && url.searchParams.get("sslmode") === "require";
  }
} catch { /* Report a fixed message without printing connection details. */ }
if (process.env.VERCEL === "1" && !validDirectUrl) {
  throw new Error("Vercel Prisma commands require a direct, unpooled DIRECT_DATABASE_URL.");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    // Neon migrations need a direct connection; local PostgreSQL retains its single-URL setup.
    url: directDatabaseUrl || env("DATABASE_URL"),
  },
});
