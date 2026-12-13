import "dotenv/config";
import { defineConfig, env } from "prisma/config";

const directDatabaseUrl = process.env.DIRECT_DATABASE_URL;
const migrationSubcommands = new Set(["dev", "deploy", "diff", "resolve", "reset", "status"]);
const cliArguments = process.argv.slice(2);
const isMigrationCommand = cliArguments.some((argument, index) =>
  argument === "migrate" && migrationSubcommands.has(cliArguments[index + 1] ?? ""));

function migrationDatabaseUrl(): string {
  if (process.env.VERCEL === "1") {
    throw new Error("Prisma migrations must be run explicitly by an operator, not during a Vercel build or runtime.");
  }

  if (directDatabaseUrl) {
    let url: URL;
    try {
      url = new URL(directDatabaseUrl);
    } catch {
      throw new Error("DIRECT_DATABASE_URL must be a valid direct PostgreSQL URL for migrations.");
    }

    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      url.hostname.includes("-pooler") ||
      (!local && url.searchParams.get("sslmode") !== "require")) {
      throw new Error("Migrations require an unpooled PostgreSQL URL; remote connections must require TLS.");
    }
    return directDatabaseUrl;
  }

  let runtimeUrl: URL;
  try {
    runtimeUrl = new URL(env("DATABASE_URL"));
  } catch {
    throw new Error("Migrations require DIRECT_DATABASE_URL; only named local PostgreSQL may use DATABASE_URL.");
  }

  if (!["postgres:", "postgresql:"].includes(runtimeUrl.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(runtimeUrl.hostname)) {
    throw new Error("Remote migrations require a direct, unpooled DIRECT_DATABASE_URL.");
  }
  return runtimeUrl.toString();
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: isMigrationCommand ? migrationDatabaseUrl() : env("DATABASE_URL"),
  },
});
