import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrivatePropertyPreview } from "@/components/private-property-preview";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Private property preview", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

export default async function PreviewPage({ params }: {
  params: Promise<{
    id: string;
  }>;
}) {
  await requireStaffRole("AGENT");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    notFound();
  return <PrivatePropertyPreview key={id} id={id} />;
}
