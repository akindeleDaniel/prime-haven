import type { Metadata } from "next";
import { AgentProfile } from "@/components/agent-profile";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "My profile" };
export default async function AgentProfilePage() {
  await requireStaffRole("AGENT");
  return <AgentProfile />;
}
