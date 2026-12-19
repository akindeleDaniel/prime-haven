import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AgentDraftEditor } from "@/components/agent-draft-editor";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "Property draft" };

export default async function EditPropertyPage({ params, searchParams }: {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaffRole("AGENT");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    notFound();
  const query = await searchParams;
  return <AgentDraftEditor key={id} id={id} duplicated={query.duplicated === "1"} submitted={query.submitted === "1"} />;
}
