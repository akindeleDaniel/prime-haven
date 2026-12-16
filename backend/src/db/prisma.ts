import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL must be set before creating PrismaClient.");
}

export function prepareDatabaseConnection(url: string): { connectionString: string; schema: string } {
  const parsed = new URL(url);
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) throw new Error("DATABASE_URL must use PostgreSQL.");

  const sslModes = parsed.searchParams.getAll("sslmode");
  const sslMode = sslModes[0];
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  const conflictingOptions = ["ssl", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat", "host"];
  if (sslModes.length > 1 || conflictingOptions.some(key => parsed.searchParams.has(key)))
    throw new Error("DATABASE_URL contains conflicting connection or TLS options.");
  const verifiedTls = sslMode === "require" || sslMode === "verify-full";
  if (!verifiedTls && !(localHost && (sslMode === undefined || sslMode === "disable")))
    throw new Error("DATABASE_URL requires verified TLS outside local PostgreSQL.");
  if (process.env.VERCEL === "1" && (!parsed.hostname.includes("-pooler") || !verifiedTls))
    throw new Error("Vercel runtime requires a TLS Neon pooled DATABASE_URL.");

  const schema = parsed.searchParams.get("schema") ?? "public";
  if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw new Error("Invalid database schema name.");
  if (schema !== "public" && parsed.hostname.includes("-pooler")) throw new Error("Pooled connections require the public schema.");
  parsed.searchParams.delete("schema");

  // pg currently treats require as verify-full, but its next major release will not.
  if (sslMode === "require") parsed.searchParams.set("sslmode", "verify-full");
  return { connectionString: parsed.toString(), schema };
}

export function createDatabaseClient(url: string): PrismaClient {
  const { connectionString, schema } = prepareDatabaseConnection(url);
  const adapter = new PrismaPg({
    connectionString,
    max: 3,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    ...(schema === "public" ? {} : { options: `-c search_path=${schema} -c timezone=UTC` }),
  }, { schema });
  return new PrismaClient({ adapter });
}

export const prisma = createDatabaseClient(databaseUrl);
