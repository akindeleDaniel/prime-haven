import type { Metadata } from "next";
import { AgentDraftEditor } from "@/components/agent-draft-editor";
import { requireStaffRole } from "@/lib/server/portal-auth";
export const metadata: Metadata = { title: "Create property draft" };
export default async function CreatePropertyPage() {
  await requireStaffRole("AGENT");
  return <AgentDraftEditor key="new" />;
}
