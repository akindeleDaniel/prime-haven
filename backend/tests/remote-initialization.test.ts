import assert from "node:assert/strict";
import { test } from "node:test";
import {
  remoteInitializationErrorDetails,
  remoteInitializationConfirmation,
  validateRemoteInitializationTarget,
} from "../scripts/lib/remote-initialization.js";

const authorization = "YES";
const pooledUrl = "postgresql://prime_haven_app:secret@ep-example-pooler.us-east-2.aws.neon.tech/prime_haven?sslmode=require&channel_binding=require";

test("remote initialization requires explicit authorization and a Neon pooled TLS target", () => {
  assert.throws(() => validateRemoteInitializationTarget(pooledUrl, undefined), /explicit operator authorization/);
  assert.throws(() => validateRemoteInitializationTarget("postgresql://localhost/prime_haven?sslmode=require", authorization), /pooled Neon URL/);
  assert.throws(() => validateRemoteInitializationTarget("postgresql://app:secret@ep-example.us-east-2.aws.neon.tech/prime_haven?sslmode=require", authorization), /pooled Neon URL/);
  assert.throws(() => validateRemoteInitializationTarget(pooledUrl.replace("sslmode=require&", ""), authorization), /pooled Neon URL/);
  assert.throws(() => validateRemoteInitializationTarget(`${pooledUrl}&schema=private`, authorization), /pooled Neon URL/);
  assert.throws(() => validateRemoteInitializationTarget(`${pooledUrl}&host=attacker.example`, authorization), /pooled Neon URL/);

  const target = validateRemoteInitializationTarget(pooledUrl, authorization);
  assert.equal(target.hostname, "ep-example-pooler.us-east-2.aws.neon.tech");
  assert.equal(remoteInitializationConfirmation("prime_haven", target.hostname), "INITIALIZE prime_haven ON ep-example-pooler.us-east-2.aws.neon.tech");
});

test("remote initialization diagnostics expose safe error categories and Prisma codes only", () => {
  const error = Object.assign(new Error("postgresql://secret-password@host/db"), {
    name: "PrismaClientKnownRequestError",
    code: "P2028",
    meta: { connectionString: "postgresql://secret-password@host/db" },
  });

  assert.deepEqual(remoteInitializationErrorDetails(error, 10_000), {
    category: "PrismaClientKnownRequestError",
    prismaCode: "P2028",
    transactionHint: "possible-acquisition-timeout",
  });
  assert.deepEqual(remoteInitializationErrorDetails(error, 30_000), {
    category: "PrismaClientKnownRequestError",
    prismaCode: "P2028",
    transactionHint: "possible-transaction-expiry",
  });
  assert.deepEqual(remoteInitializationErrorDetails(new Error("private"), 0), {
    category: "Error",
    prismaCode: "none",
    transactionHint: "not-applicable",
  });
});
