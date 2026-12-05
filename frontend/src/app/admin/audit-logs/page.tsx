import type { Metadata } from "next";
import { AuditLogs } from "@/components/audit-logs";
import { auditQuery } from "@/lib/audit";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "Audit logs" };
export default async function AuditLogsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaffRole("ADMINISTRATOR");
  const input = await searchParams;
  const query = auditQuery(input);
  return <AuditLogs key={query} query={query} filters={input} />;
}
