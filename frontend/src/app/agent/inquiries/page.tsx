import type { Metadata } from "next";
import { InquiryManagement } from "@/components/inquiry-management";
import { inquiryQuery } from "@/lib/inquiries";
import { requireStaffRole } from "@/lib/server/portal-auth";
export const metadata: Metadata = { title: "My inquiries" };
export default async function AgentInquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaffRole("AGENT");
  const query = inquiryQuery(await searchParams, false);
  return <InquiryManagement key={query} role="agent" query={query} />;
}
