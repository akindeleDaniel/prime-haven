import "dotenv/config";
import { open, readFile, stat, unlink } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { z } from "zod";
import { prisma } from "../src/db/prisma.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";
import { InquiryPrivacyService, privacyRecordSchema } from "../src/inquiries/privacy.js";
import { inquiryEtag } from "../src/inquiries/persistence.js";

const argv = process.argv.slice(2), command = argv.shift();

const flags = new Map<string, string | true>();

async function confirmTarget() {
  const url = new URL(process.env.DATABASE_URL!);
  if (!flags.has("--confirm-database")) {
    await confirmLocalDevelopmentDatabase(prisma, url.toString());
    return;
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || [...url.searchParams.keys()].some(key => !["schema", "sslmode"].includes(key)))
    throw new Error("INVALID_TARGET");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && !["require", "verify-full"].includes(url.searchParams.get("sslmode") ?? ""))
    throw new Error("TLS_REQUIRED");
  const [actual] = await prisma.$queryRaw<{
    database: string;
    schema: string;
  }[]> `SELECT current_database() AS database, current_schema() AS schema`;
  if (actual?.database !== flags.get("--confirm-database") || actual.database !== decodeURIComponent(url.pathname.slice(1)) || actual.schema !== (url.searchParams.get("schema") ?? "public"))
    throw new Error("TARGET_MISMATCH");
}

const value = (key: string) => {
  const result = flags.get(key); if (typeof result !== "string")
    throw new Error("MISSING_ARGUMENT"); return result;
};

try {
  const allowed: Record<string, string[]> = { retention: ["--execute", "--confirm-database"], "verify-deletion": ["--administrator", "--inquiry", "--confirm-database"], export: ["--output", "--confirm-database"], restore: ["--ledger", "--isolated-restore", "--execute", "--confirm-database"] };
  if (!command || !allowed[command])
    throw new Error("UNKNOWN_COMMAND");
  while (argv.length) {
    const flag = argv.shift()!;
    if (!allowed[command]!.includes(flag) || flags.has(flag))
      throw new Error("UNKNOWN_ARGUMENT");
    if (["--execute", "--isolated-restore"].includes(flag))
      flags.set(flag, true);
    else {
      const argument = argv.shift();
      if (!argument || argument.startsWith("--"))
        throw new Error("MISSING_ARGUMENT");
      flags.set(flag, argument);
    }
  }
  await confirmTarget();
  const service = new InquiryPrivacyService(prisma);
  if (command === "retention") {
    console.log(JSON.stringify(flags.has("--execute") ? await service.runBatch(100) : { dueInNextBatch: (await service.candidates(100)).length, executed: false }));
  } else if (command === "verify-deletion") {
    if (!process.stdin.isTTY || !process.stdout.isTTY)
      throw new Error("INTERACTIVE_REQUIRED");
    const administratorId = z.string().uuid().parse(value("--administrator")), inquiryId = z.string().uuid().parse(value("--inquiry"));
    const inquiry = await prisma.inquiry.findUniqueOrThrow({ where: { id: inquiryId }, select: { id: true, version: true } });
    const reader = createInterface({ input: process.stdin, output: process.stdout });
    try {
      console.log("Use this command only after reviewing this inquiry through authorized access and verifying the requester through an established trusted channel. Do not upload or paste identity evidence here.");
      if (await reader.question("Type AUTHORITY VERIFIED after independently checking identity, authority and inquiry scope: ") !== "AUTHORITY VERIFIED")
        throw new Error("VERIFICATION_REQUIRED");
      if (await reader.question("Type DELETION PERMITTED after resolving applicable retention obligations/holds: ") !== "DELETION PERMITTED")
        throw new Error("OBLIGATIONS_UNRESOLVED");
      const proof = await service.authorizeDeletion(administratorId, inquiryId, inquiryEtag(inquiry));
      console.log("Single-use reference for the named Administrator; expires in one hour. Treat it as a secret, do not log or commit it:");
      console.log(JSON.stringify(proof));
    } finally {
      reader.close();
    }
  } else if (command === "export") {
    const output = value("--output"), file = await open(output, "wx", 0o600);
    let complete = false, count = 0;
    try {
      await file.write('{"format":"prime-haven-privacy-v1"}\n');
      await prisma.$transaction(async (tx) => {
        let cursor: string | undefined;
        do {
          const page = await service.records(cursor, 500, tx);
          for (const record of page.data) {
            await file.write(JSON.stringify(record) + "\n");
            count++;
          }
          cursor = page.next ?? undefined;
        } while (cursor);
      }, { isolationLevel: "RepeatableRead", timeout: 60000 });
      await file.write(JSON.stringify({ complete: true, count }) + "\n");
      await file.sync();
      complete = true;
    } finally {
      await file.close();
      if (!complete)
        await unlink(output);
    }
    console.log(JSON.stringify({ exported: count }));
  } else {
    // This is not an ordinary production endpoint. Operator must stop all traffic/workers first.
    if (!flags.has("--isolated-restore") || process.env.NODE_ENV === "production" || !/^restore_[a-z0-9_]+$/.test(new URL(process.env.DATABASE_URL!).searchParams.get("schema") ?? ""))
      throw new Error("ISOLATED_RESTORE_REQUIRED");
    const ledger = value("--ledger");
    if ((await stat(ledger)).size > 50_000_000)
      throw new Error("LEDGER_TOO_LARGE");
    const lines = (await readFile(ledger, "utf8")).trimEnd().split("\n").map(line => JSON.parse(line));
    z.strictObject({ format: z.literal("prime-haven-privacy-v1") }).parse(lines.shift());
    const footer = z.strictObject({ complete: z.literal(true), count: z.number().int().nonnegative() }).parse(lines.pop());
    const records = lines.map(line => privacyRecordSchema.parse(line));
    if (footer.count !== records.length)
      throw new Error("INCOMPLETE_LEDGER");
    if (flags.has("--execute")) {
      for (const record of records)
        await service.reconcile(record);
      // Drain due cleanup before releasing an isolated restore. All runs remain bounded.
      for (; ;) {
        const batch = await service.runBatch(100);
        if (batch.examined < 100)
          break;
      }
    }
    console.log(JSON.stringify({ records: records.length, executed: flags.has("--execute") }));
  }
} catch {
  console.error("Privacy maintenance refused or failed. Check command/arguments, confirmed database, protected permissions, verification and isolated-restore requirements. No raw error or personal data is logged; retry after correcting the cause.");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
