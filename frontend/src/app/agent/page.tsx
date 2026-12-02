import { AgentOverview } from "@/components/agent-overview";
import { requireStaffRole } from "@/lib/server/portal-auth";
export default async function AgentPage() {
  const agent = await requireStaffRole("AGENT");
  return <AgentOverview name={agent.name} />;
}
