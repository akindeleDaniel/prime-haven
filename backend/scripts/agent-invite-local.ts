import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { prisma } from "../src/db/prisma.js";
import { confirmLocalDevelopmentDatabase } from "../src/db/local.js";
import { AuthService } from "../src/auth/service.js";
import { AdministrationService } from "../src/admin/service.js";
import { loginSchema, parseInput } from "../src/auth/validation.js";
import { issueLocalAgentInvitation, localActivationOrigin } from "./lib/local-agent-invitation.js";

let hidden = false;

let sessionToken: string | undefined;

const auth = new AuthService(prisma);

const terminal = new Writable({
  write(chunk, _encoding, callback) {
    if (!hidden)
      process.stdout.write(chunk);
    callback();
  }
});

try {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CI || process.argv.length !== 2)
    throw new Error("INTERACTIVE_REQUIRED");
  const origin = localActivationOrigin(process.env.APP_ORIGIN);
  const database = await confirmLocalDevelopmentDatabase(prisma, process.env.DATABASE_URL!);
  const reader = createInterface({ input: process.stdin, output: terminal, terminal: true });
  const cancellation = new AbortController();
  reader.on("SIGINT", () => cancellation.abort());
  const ask = (question: string) => reader.question(question, { signal: cancellation.signal });
  try {
    const confirmation = await ask(`Local database ${database.hostname}/${database.pathname.slice(1)}. Type ISSUE LOCAL INVITATION to continue: `);
    if (confirmation !== "ISSUE LOCAL INVITATION")
      throw new Error("CANCELLED");
    const email = await ask("Existing administrator email: ");
    process.stdout.write("Administrator password (hidden): ");
    hidden = true;
    let password: string;
    try {
      password = await ask("");
    } finally {
      hidden = false;
      process.stdout.write("\n");
    }
    const credentials = parseInput(loginSchema, { email, password });
    password = "";
    const session = await auth.login(credentials.email, credentials.password);
    credentials.password = "";
    if (!("token" in session))
      throw new Error("Administrator email verification is required; local invitation issuance cannot continue.");
    sessionToken = session.token;
    if (session.user.role !== "ADMINISTRATOR")
      throw new Error("ADMINISTRATOR_REQUIRED");
    const administration = new AdministrationService(prisma);
    let page = 1;
    while (true) {
      const agents = await administration.agents(session.user, session.token, new URLSearchParams({ accountStatus: "ACTIVE", activated: "false", sort: "name_asc", page: String(page), pageSize: "20" }));
      if (!agents.data.length) {
        process.stdout.write("No eligible unactivated agents on this page. Create an agent through administration first.\n");
        break;
      }
      process.stdout.write(`\nEligible agents — page ${page} of ${agents.pagination.totalPages}:\n`);
      agents.data.forEach((agent, index) => process.stdout.write(`${index + 1}. ${agent.name} (${agent.email})\n`));
      const selection = (await ask("Select a number, n for next page, p for previous page, or q to cancel: ")).trim();
      if (selection === "q")
        break;
      if (selection === "n" && page < agents.pagination.totalPages) {
        page++;
        continue;
      }
      if (selection === "p" && page > 1) {
        page--;
        continue;
      }
      if (!/^[1-9]\d?$/.test(selection)) {
        process.stdout.write("Choose one of the listed agents.\n");
        continue;
      }
      const agent = agents.data[Number(selection) - 1];
      if (!agent) {
        process.stdout.write("Choose one of the listed agents.\n");
        continue;
      }
      if (await ask(`Replace all previous invitations for ${agent.name}? Type ISSUE to confirm: `) !== "ISSUE")
        break;
      const invitation = await issueLocalAgentInvitation(prisma, { connection: process.env.DATABASE_URL!, origin: origin.origin, actorId: session.user.id, agentId: agent.id, etag: agent.etag, sessionToken: session.token });
      // Deliberate private TTY output only. Never use a logger, file, clipboard or HTTP response.
      process.stdout.write(`\nPrivate local activation link (single use; expires ${invitation.expiresAt.toISOString()}):\n${invitation.link}\n\nNo email was sent. Email delivery is recorded as FAILED. Keep this terminal link private.\n`);
      break;
    }
  } finally {
    hidden = false;
    reader.close();
  }
} catch {
  process.stderr.write("Local invitation issuance was cancelled, failed or refused. Use an interactive terminal, confirmed local development database/origin, valid administrator credentials and an eligible unactivated agent. Refresh account details after a concurrent change.\n");
  process.exitCode = 1;
} finally {
  try {
    if (sessionToken)
      await auth.logout(sessionToken);
  } catch {
    process.stderr.write("Could not revoke the temporary administrator session; it remains subject to normal expiry.\n");
    process.exitCode = 1;
  }
  await prisma.$disconnect();
}
