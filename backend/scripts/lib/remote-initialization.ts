const safeErrorCategories = new Set([
  "ApiError",
  "DatabaseError",
  "DriverAdapterError",
  "Error",
  "PrismaClientInitializationError",
  "PrismaClientKnownRequestError",
  "PrismaClientRustPanicError",
  "PrismaClientUnknownRequestError",
  "PrismaClientValidationError",
  "RangeError",
  "TypeError",
]);

export function remoteInitializationErrorDetails(error: unknown, elapsedMs: number): {
  category: string;
  prismaCode: string;
  transactionHint: string;
} {
  const errorName = error instanceof Error ? error.name : "";
  const category = safeErrorCategories.has(errorName)
    ? errorName
    : error instanceof Error ? "Error" : "NonError";
  const code = error && typeof error === "object" && "code" in error
    ? error.code
    : undefined;
  const prismaCode = typeof code === "string" && /^P\d{4}$/.test(code) ? code : "none";
  const transactionHint = prismaCode !== "P2028"
    ? "not-applicable"
    : elapsedMs >= 25_000
      ? "possible-transaction-expiry"
      : elapsedMs >= 8_000 && elapsedMs <= 15_000
        ? "possible-acquisition-timeout"
        : "unclassified-P2028";

  return {
    category,
    prismaCode,
    transactionHint,
  };
}

export function validateRemoteInitializationTarget(
  connection: string | undefined,
  authorization: string | undefined,
): URL {
  if (authorization !== "YES")
    throw new Error("Remote initialization requires explicit operator authorization.");
  if (!connection)
    throw new Error("A temporary Neon pooled DATABASE_URL is required.");

  let url: URL;
  try {
    url = new URL(connection);
  } catch {
    throw new Error("DATABASE_URL must be a valid Neon pooled PostgreSQL URL.");
  }

  const database = url.pathname.slice(1);
  const forbiddenParameters = new Set(["host", "hostaddr", "options", "sslcert", "sslkey", "sslrootcert"]);
  const overridesTarget = [...url.searchParams.keys()].some(key => forbiddenParameters.has(key.toLowerCase()));
  const schema = url.searchParams.getAll("schema");

  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname.endsWith(".neon.tech") || !url.hostname.includes("-pooler.") ||
    url.searchParams.getAll("sslmode").length !== 1 || url.searchParams.get("sslmode") !== "require" ||
    (schema.length > 0 && (schema.length !== 1 || schema[0] !== "public")) ||
    !/^[A-Za-z0-9_-]+$/.test(database) || overridesTarget || url.hash) {
    throw new Error("Remote initialization requires a pooled Neon URL with TLS, the public schema, and no target overrides.");
  }

  return url;
}

export function remoteInitializationConfirmation(database: string, hostname: string): string {
  return `INITIALIZE ${database} ON ${hostname}`;
}
