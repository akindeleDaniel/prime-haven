import "dotenv/config";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prisma, createDatabaseClient } from "../src/db/prisma.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";

const execute = promisify(execFile);
test("Prisma deploy is reproducible and a real PostgreSQL backup restores into a fresh isolated database", { timeout: 120000 }, async () => {
  const source = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  const suffix = randomBytes(8).toString("hex"), names = [`ph_review_${suffix}`, `ph_restore_${suffix}`];
  const created: string[] = [], clients: ReturnType<typeof createDatabaseClient>[] = [];
  const directory = await mkdtemp(join(tmpdir(), "prime-haven-review-"));
  const credentials = { ...process.env, PGPASSWORD: decodeURIComponent(source.password), PGCONNECT_TIMEOUT: "5" };
  const connection = ["--host", source.hostname.replace(/^\[|\]$/g, ""), "--port", source.port || "5432", "--username", decodeURIComponent(source.username)];
  try {
    for (const name of names) {
      assert.match(name, /^ph_(review|restore)_[a-f0-9]{16}$/);
      await prisma.$executeRawUnsafe(`CREATE DATABASE "${name}"`); created.push(name);
    }
    const target = new URL(source); target.pathname = `/${names[0]}`; target.searchParams.set("schema", "public");
    const env = { ...credentials, DATABASE_URL: target.toString(), DIRECT_DATABASE_URL: target.toString(), NODE_ENV: "test" };
    const deployed = await execute(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env, timeout: 60000 });
    assert.match(deployed.stdout, /successfully applied/);
    const repeated = await execute(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env, timeout: 30000 });
    assert.match(repeated.stdout, /No pending migrations/);
    await execute(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { env, timeout: 30000 });
    const db = createDatabaseClient(target.toString()); clients.push(db);
    const user = await db.user.create({ data: { name: "Fictional restore fixture", email: "restore@example.test", phone: "+2348000000001", role: "AGENT" } });
    const [{ count }] = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`;
    assert(count >= 12n);
    const file = join(directory, "isolated.dump");
    await execute("pg_dump", [...connection, "--format=custom", "--no-owner", "--no-acl", "--file", file, names[0]!], { env: credentials, timeout: 30000 });
    await execute("pg_restore", [...connection, "--exit-on-error", "--no-owner", "--no-acl", "--dbname", names[1]!, file], { env: credentials, timeout: 30000 });
    target.pathname = `/${names[1]}`;
    const restored = createDatabaseClient(target.toString()); clients.push(restored);
    assert.equal((await restored.user.findUniqueOrThrow({ where: { id: user.id } })).name, "Fictional restore fixture");
    const [history] = await restored.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`;
    assert.equal(history!.count, count);
    assert.equal(await restored.inquiry.count(), 0);
  } finally {
    for (const client of clients) await client.$disconnect();
    // Only the fresh, random databases successfully created by this invocation are removed.
    for (const name of created.reverse()) {
      assert.match(name, /^ph_(review|restore)_[a-f0-9]{16}$/);
      await prisma.$executeRawUnsafe(`DROP DATABASE "${name}"`);
    }
    await prisma.$disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
