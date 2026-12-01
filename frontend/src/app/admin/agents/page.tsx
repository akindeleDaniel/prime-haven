import { requireStaffRole } from "@/lib/server/portal-auth";
import { agentQuery } from "@/lib/admin-client";
import { AgentList } from "@/components/admin-agents";
export default async function AgentsPage({ searchParams }: PageProps<"/admin/agents">) {
  await requireStaffRole("ADMINISTRATOR");
  const query = agentQuery(await searchParams);
  return <AgentList key={query} query={query} />;
}
