import { notFound } from "next/navigation";
import { requireStaffRole } from "@/lib/server/portal-auth";
import { AdminPropertyReview } from "@/components/admin-property-review";

type Props = { params: Promise<{ id: string }> };
export default async function PropertyReviewPage({ params }: Props) {
  await requireStaffRole("ADMINISTRATOR");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  return <AdminPropertyReview id={id} />;
}
