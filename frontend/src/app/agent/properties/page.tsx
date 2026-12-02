import type { Metadata } from "next";
import { AgentInventory } from "@/components/agent-inventory";
import { propertyQuery } from "@/lib/agent-properties";
import { requireStaffRole } from "@/lib/server/portal-auth";
export const metadata: Metadata = { title: "My properties" };
export default async function MyPropertiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaffRole("AGENT");
  const query = propertyQuery(await searchParams);
  return <AgentInventory key={query} query={query} />;
}
