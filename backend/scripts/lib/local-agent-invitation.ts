import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { confirmLocalDevelopmentDatabase } from "../../src/db/local.js";
import { AuthService, tokenPattern } from "../../src/auth/service.js";
import { EmailDeliveryError, type InvitationEmail } from "../../src/auth/email.js";

export function localActivationOrigin(value: string | undefined): URL {
  const origin = new URL(value ?? "");
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
    !["http:", "https:"].includes(origin.protocol) || origin.href !== `${origin.origin}/` || origin.username || origin.password ||
    (origin.protocol === "http:" && process.env.AUTH_ALLOW_LOCAL_HTTP !== "true")) {
    throw new Error("LOCAL_ORIGIN_REQUIRED");
  }
  return origin;
}

// This helper has no HTTP route. Only the guarded interactive CLI prints its result.
export async function issueLocalAgentInvitation(db: PrismaClient, input: {
  connection: string;
  origin: string;
  actorId: string;
  agentId: string;
  etag: string;
  sessionToken: string;
}): Promise<{
  link: string;
  expiresAt: Date;
}> {
  const origin = localActivationOrigin(input.origin);
  await confirmLocalDevelopmentDatabase(db, input.connection);
  let captured: InvitationEmail | undefined;
  const service = new AuthService(db, () => new Date(), {
    sendInvitation: async (message) => {
      captured = message;
      // Terminal delivery is not email delivery. Persist FAILED via the existing service.
      throw new EmailDeliveryError(false);
    },
    sendPasswordReset: async () => { throw new Error("LOCAL_INVITATION_ONLY"); },
  });
  await service.resendAgentInvitation(input.actorId, input.agentId, input.etag, input.sessionToken);
  if (!captured || !tokenPattern.test(captured.token))
    throw new Error("INVITATION_NOT_ISSUED");
  const link = new URL("/activate", origin);
  link.searchParams.set("token", captured.token);
  return { link: link.toString(), expiresAt: captured.expiresAt };
}
