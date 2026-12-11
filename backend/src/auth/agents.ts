import type { Prisma } from "../generated/prisma/client.js";
import { resourceEtag } from "../admin/common.js";

export const agentInclude = {
  invitations: {
    where: { revokedAt: null }, orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], take: 1,
    select: { id: true, expiresAt: true, consumedAt: true }
  }
} satisfies Prisma.UserInclude;

export type AgentRow = Prisma.UserGetPayload<{
  include: typeof agentInclude;
}>;

export function agentProjection(row: AgentRow, now = new Date()) {
  const invitation = row.invitations[0];
  const data = {
    id: row.id, role: row.role, name: row.name, email: row.email, phone: row.phone, photoUrl: row.photoUrl, biography: row.biography,
    accountStatus: row.accountStatus, passwordActivatedAt: row.passwordActivatedAt,
    invitation: { expiresAt: invitation?.expiresAt ?? null, status: row.passwordActivatedAt ? "ACCEPTED" : !invitation ? "NONE" : invitation.expiresAt <= now ? "EXPIRED" : "PENDING" },
    createdAt: row.createdAt, updatedAt: row.updatedAt
  };
  return { ...data, etag: resourceEtag("agent", [data, row.version, invitation?.id]) };
}
