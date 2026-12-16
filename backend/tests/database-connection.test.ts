import "dotenv/config";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { prepareDatabaseConnection } from "../src/db/prisma.js";

const pooled = "postgresql://fictional:fictional@ep-fictional-pooler.us-east-2.aws.neon.tech/fictional";

test("production pooled URLs use verified TLS with the existing require mode or explicit verify-full", () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    for (const mode of ["require", "verify-full"]) {
      const { connectionString, schema } = prepareDatabaseConnection(`${pooled}?sslmode=${mode}&channel_binding=require`);
      const prepared = new URL(connectionString);
      assert.equal(prepared.searchParams.get("sslmode"), "verify-full");
      assert.equal(prepared.searchParams.get("channel_binding"), "require");
      assert.equal(schema, "public");

      // Constructing a pg client parses the URL but does not open a connection.
      const client = new Client({ connectionString });
      assert.notEqual(client.connectionParameters.ssl, false);
      if (typeof client.connectionParameters.ssl === "object") {
        assert.notEqual(client.connectionParameters.ssl.rejectUnauthorized, false);
        assert.equal(client.connectionParameters.ssl.checkServerIdentity, undefined);
      }
    }
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});

test("production rejects weak TLS, conflicting options and an unpooled host", () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    for (const suffix of [
      "", "?sslmode=disable", "?sslmode=prefer", "?sslmode=verify-ca", "?sslmode=no-verify",
      "?sslmode=require&sslmode=verify-full", "?sslmode=require&ssl=0",
      "?sslmode=require&uselibpqcompat=true", "?sslmode=require&host=localhost",
    ]) {
      assert.throws(() => prepareDatabaseConnection(`${pooled}${suffix}`));
    }
    assert.throws(() => prepareDatabaseConnection(pooled.replace("-pooler", "") + "?sslmode=verify-full"));
    assert.throws(() => prepareDatabaseConnection(`${pooled}?sslmode=verify-full&schema=private`));
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});

test("local PostgreSQL accepts its existing plain connection and isolated schema", () => {
  const previous = process.env.VERCEL;
  delete process.env.VERCEL;
  try {
    for (const suffix of ["", "?sslmode=disable", "?schema=isolated_test"]) {
      const { connectionString, schema } = prepareDatabaseConnection(`postgresql://fictional:fictional@localhost/fictional${suffix}`);
      assert.equal(schema, suffix.includes("schema") ? "isolated_test" : "public");
      assert.equal(new URL(connectionString).searchParams.has("schema"), false);
    }
    assert.throws(() => prepareDatabaseConnection("postgresql://fictional:fictional@localhost/fictional?sslmode=no-verify"));
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});
