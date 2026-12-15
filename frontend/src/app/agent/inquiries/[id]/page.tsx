import type { Metadata } from "next";
import { InquiryManagement } from "@/components/inquiry-management";
import { inquiryQuery } from "@/lib/inquiries";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = {
  title: "Inquiry details",
  robots: { index: false, follow: false, nocache: true },
};

export default async function AgentInquiryPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaffRole("AGENT");
  const { id } = await params;
  const query = inquiryQuery(await searchParams, false);
  return <InquiryManagement key={id} role="agent" id={id} query={query} returnHref={`/agent/inquiries?${query}`} />;
}
