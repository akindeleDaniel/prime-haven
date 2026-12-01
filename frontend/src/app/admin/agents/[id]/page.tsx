import { notFound } from "next/navigation";
import { requireStaffRole } from "@/lib/server/portal-auth";
import { AgentDetails } from "@/components/admin-agent-details";
export default async function AgentPage({ params }: PageProps<"/admin/agents/[id]">) {
  await requireStaffRole("ADMINISTRATOR");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  return <AgentDetails id={id} />;
}
