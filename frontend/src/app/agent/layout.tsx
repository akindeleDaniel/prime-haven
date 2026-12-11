import type { Metadata } from "next";
import "../admin/admin.css";
import "./agent.css";
import "../inquiry-management.css";
import "../staff-sections.css";
import { AgentShell } from "@/components/agent-shell";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "Agent workspace", robots: { index: false, follow: false, nocache: true } };

export default async function AgentLayout({ children }: { children: React.ReactNode }) {
  const agent = await requireStaffRole("AGENT");
  return <AgentShell name={agent.name} photoUrl={agent.photoUrl}>
    {children}
  </AgentShell>;
}
