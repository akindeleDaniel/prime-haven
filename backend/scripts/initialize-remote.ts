import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { AuthService } from "../src/auth/service.js";
import { initializeAmenities } from "../src/admin/amenity-initialization.js";
import { initializeFictionalSettings } from "../src/admin/settings.js";
import { prisma } from "../src/db/prisma.js";
import { ApiError } from "../src/http/errors.js";
import {
  remoteInitializationErrorDetails,
  remoteInitializationConfirmation,
  validateRemoteInitializationTarget,
} from "./lib/remote-initialization.js";

let hidden = false;
let stage = "preflight";
let stageStartedAt = performance.now();

const terminal = new Writable({
  write(chunk, _encoding, callback) {
    if (!hidden)
      process.stdout.write(chunk);
    callback();
  },
});

try {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new Error("Remote initialization requires an interactive terminal.");

  const target = validateRemoteInitializationTarget(
    process.env.DATABASE_URL,
    process.env.PRIME_HAVEN_REMOTE_INIT_AUTHORIZED,
  );
  const expectedDatabase = target.pathname.slice(1);
  const [identity] = await prisma.$queryRaw<{
    database: string;
    role: string;
    schema: string;
  }[]>`SELECT current_database() AS database, current_user AS role, current_schema() AS schema`;

  if (!identity || identity.database !== expectedDatabase ||
    identity.role !== "prime_haven_app" || identity.schema !== "public") {
    throw new Error("Connected database identity did not match the expected production database, application role, and public schema.");
  }

  const confirmation = remoteInitializationConfirmation(expectedDatabase, target.hostname);
  console.log(`Verified Neon target: ${expectedDatabase} on ${target.hostname} as ${identity.role}, schema ${identity.schema}.`);
  console.log("Compare this database name and endpoint with the intended Neon production project before continuing.");

  const reader = createInterface({ input: process.stdin, output: terminal, terminal: true });
  try {
    if (await reader.question(`Type ${confirmation} to continue: `) !== confirmation)
      throw new Error("Remote initialization was not confirmed.");

    stage = "first administrator initialization";
    stageStartedAt = performance.now();
    const administratorCount = await prisma.user.count({ where: { role: "ADMINISTRATOR" } });
    if (administratorCount > 0) {
      console.log("Existing administrator preserved; no administrator was changed.");
    } else {
      const name = await reader.question("Administrator name: ");
      const email = await reader.question("Administrator email: ");
      const phone = await reader.question("Phone in international format (+234...): ");
      let password = "";
      let passwordConfirmation = "";
      try {
        process.stdout.write("Password (hidden, 10+ characters, <=72 UTF-8 bytes): ");
        hidden = true;
        password = await reader.question("");
        process.stdout.write("\nConfirm password (hidden): ");
        passwordConfirmation = await reader.question("");
        hidden = false;
        process.stdout.write("\n");
        if (passwordConfirmation !== password)
          throw new Error("Passwords did not match.");

        const id = await new AuthService(prisma).bootstrap({ name, email, phone, password });
        console.log(`First administrator initialized (${id}).`);
      } finally {
        password = "";
        passwordConfirmation = "";
        hidden = false;
      }
    }

    stage = "fictional website settings initialization";
    stageStartedAt = performance.now();
    const settings = await initializeFictionalSettings(prisma, "remote");
    console.log(settings.created
      ? "Fictional website settings initialized; existing settings were not replaced."
      : "Existing website settings preserved.");

    stage = "default amenity initialization";
    stageStartedAt = performance.now();
    const amenities = await initializeAmenities(prisma);
    console.log(`Default amenities: ${amenities.created.length} created, ${amenities.preserved.length} preserved.`);
  } finally {
    hidden = false;
    reader.close();
  }
} catch (error) {
  const elapsedMs = Math.max(0, Math.round(performance.now() - stageStartedAt));
  const details = remoteInitializationErrorDetails(error, elapsedMs);
  const diagnostic = `category=${details.category}, prismaCode=${details.prismaCode}, transactionHint=${details.transactionHint}, elapsedMs=${elapsedMs}`;
  if (error instanceof ApiError) {
    console.error(`${error.message} (${diagnostic}).`);
  } else {
    console.error(`Remote initialization failed during ${stage} (${diagnostic}); any completed steps remain in place, and existing administrators and settings were not overwritten.`);
  }
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
