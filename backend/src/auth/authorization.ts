import type { Prisma } from "../generated/prisma/client.js";
import { hashToken, type CurrentUser } from "./service.js";
import { ApiError } from "../http/errors.js";
export async function staff(tx: Prisma.TransactionClient, actor: CurrentUser, token: string, now: Date, admin = false) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.id}::uuid FOR UPDATE`;
  const user = await tx.user.findUnique({ where: { id: actor.id } });
  const session = await tx.session.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!user || user.accountStatus !== "ACTIVE" || !user.passwordHash || !user.passwordActivatedAt || !session || session.userId !== user.id || session.revokedAt || session.idleExpiresAt <= now || session.absoluteExpiresAt <= now)
    throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required.");
  if ((admin && user.role !== "ADMINISTRATOR") || !["AGENT", "ADMINISTRATOR"].includes(user.role)) throw new ApiError(403, "FORBIDDEN", "This role cannot perform the operation.");
  return user;
}
