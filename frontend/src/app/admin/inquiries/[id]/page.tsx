import type { Metadata } from "next";
import { InquiryManagement } from "@/components/inquiry-management";
import { inquiryQuery } from "@/lib/inquiries";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = {
  title: "Inquiry details",
  robots: { index: false, follow: false, nocache: true },
};

export default async function AdminInquiryPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaffRole("ADMINISTRATOR");
  const { id } = await params;
  const query = inquiryQuery(await searchParams, true);
  return <InquiryManagement key={id} role="admin" id={id} query={query} returnHref={`/admin/inquiries?${query}`} />;
}
