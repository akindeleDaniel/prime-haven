import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL must be set before creating PrismaClient.");
}

export function createDatabaseClient(url: string): PrismaClient {
  const parsed = new URL(url);
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) throw new Error("DATABASE_URL must use PostgreSQL.");
  if (process.env.VERCEL === "1" && (!parsed.hostname.includes("-pooler") || parsed.searchParams.get("sslmode") !== "require"))
    throw new Error("Vercel runtime requires a TLS Neon pooled DATABASE_URL.");
  const schema = parsed.searchParams.get("schema") ?? "public";
  if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw new Error("Invalid database schema name.");
  if (schema !== "public" && parsed.hostname.includes("-pooler")) throw new Error("Pooled connections require the public schema.");
  parsed.searchParams.delete("schema");
  const adapter = new PrismaPg({
    connectionString: parsed.toString(),
    max: 3,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    ...(schema === "public" ? {} : { options: `-c search_path=${schema} -c timezone=UTC` }),
  }, { schema });
  return new PrismaClient({ adapter });
}

export const prisma = createDatabaseClient(databaseUrl);
