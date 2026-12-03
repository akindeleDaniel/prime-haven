import type { Metadata } from "next";
import { InquiryManagement } from "@/components/inquiry-management";
import { inquiryQuery } from "@/lib/inquiries";
import { requireStaffRole } from "@/lib/server/portal-auth";
export const metadata: Metadata = { title: "Agency inquiries" };
export default async function AdminInquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaffRole("ADMINISTRATOR");
  const query = inquiryQuery(await searchParams, true);
  return <InquiryManagement key={query} role="admin" query={query} />;
}
