import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { assignPrimeHavenFolderManager, CloudinarySetupError, confirmTargetKey, inspectPrimeHavenFolderAccess } from "./lib/prime-haven-folder-access.js";

let hidden = false;

let step = "checking the local terminal";

const terminal = new Writable({
  write(chunk, _encoding, callback) {
    if (!hidden)
      process.stdout.write(chunk);
    callback();
  }
});

try {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CI || process.env.NODE_ENV === "production" || process.argv.length !== 2)
    throw new Error("Interactive local terminal required.");
  const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? "";
  const target = { key: process.env.CLOUDINARY_API_KEY ?? "", secret: process.env.CLOUDINARY_API_SECRET ?? "" };
  const reader = createInterface({ input: process.stdin, output: terminal, terminal: true });
  const cancellation = new AbortController();
  reader.on("SIGINT", () => cancellation.abort());
  const ask = (question: string) => reader.question(question, { signal: cancellation.signal });
  const secret = async (label: string) => {
    process.stdout.write(label);
    hidden = true;
    try {
      return (await ask("")).trim();
    } finally {
      hidden = false;
      process.stdout.write("\n");
    }
  };
  let admin = { key: "", secret: "" };
  try {
    step = "reading the Prime Haven key";
    const confirmedKey = await secret("Prime Haven application API key from backend/.env, not the MediaFlow admin key (hidden): ");
    confirmTargetKey(confirmedKey, target.key);
    step = "reading the administrative key";
    admin.key = await secret("Separate authorized administrative API key (hidden): ");
    step = "reading the administrative secret";
    admin.secret = await secret("Its administrative API secret (hidden): ");
    step = "checking Cloudinary keys and folders";
    const inspection = await inspectPrimeHavenFolderAccess({ cloud, target, admin });
    process.stdout.write(`Verified cloud ${cloud}, dedicated application key, dynamic folder mode, and prime-haven/properties plus prime-haven/profiles.\n`);
    if (inspection.alreadyAssigned) {
      process.stdout.write("Folder manager is already assigned directly to the Prime Haven key. No change made.\n");
    } else {
      step = "reading confirmation";
      const confirmation = await ask("Grant folder manager to the Prime Haven key on prime-haven and its subfolders? Type GRANT PRIME HAVEN: ");
      if (confirmation !== "GRANT PRIME HAVEN")
        throw new CloudinarySetupError("Confirmation phrase did not match; no assignment was requested.");
      step = "assigning and verifying folder manager";
      const outcome = await assignPrimeHavenFolderManager({ cloud, target, admin, folderId: inspection.folderId });
      process.stdout.write(outcome === "assigned" ? "Folder manager assignment verified.\n" : "Folder manager was already assigned. No change made.\n");
    }
  } finally {
    admin.key = "";
    admin.secret = "";
    target.secret = "";
    hidden = false;
    reader.close();
  }
} catch (error) {
  const detail = error instanceof CloudinarySetupError ? error.message
    : error instanceof Error && error.name === "AbortError" ? `Cancelled while ${step}; no assignment was requested.`
      : `Unexpected failure while ${step}; no automatic retry was made.`;
  process.stderr.write(`Prime Haven folder setup stopped: ${detail}\n`);
  process.exitCode = 1;
}
