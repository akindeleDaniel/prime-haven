import "dotenv/config";
import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { prisma, createDatabaseClient } from "../src/db/prisma.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";

test("notification migration keeps existing public settings and leaves private address null", async () => {
  const source = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  const schema = `notification_migration_${randomBytes(8).toString("hex")}`;
  assert.match(schema, /^notification_migration_[0-9a-f]{16}$/);
  let created = false;
  const url = new URL(source);
  url.searchParams.set("schema", schema);
  const isolated = createDatabaseClient(url.toString());
  try {
    await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    created = true;
    await isolated.$executeRawUnsafe('CREATE TABLE "SiteSettings" ("id" INTEGER PRIMARY KEY, "contactEmail" TEXT NOT NULL)');
    await isolated.$executeRawUnsafe('INSERT INTO "SiteSettings" ("id", "contactEmail") VALUES (1, \'hello@primehaven.example\')');
    const migration = await readFile("prisma/migrations/20261214010000_administrator_notification_email/migration.sql", "utf8");
    await isolated.$executeRawUnsafe(migration);
    const rows = await isolated.$queryRaw<Array<{ contactEmail: string; administratorNotificationEmail: string | null }>>`
      SELECT "contactEmail", "administratorNotificationEmail" FROM "SiteSettings" WHERE id = 1
    `;
    assert.deepEqual(rows, [{ contactEmail: "hello@primehaven.example", administratorNotificationEmail: null }]);
  } finally {
    await isolated.$disconnect();
    if (created)
      await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await prisma.$disconnect();
  }
});
