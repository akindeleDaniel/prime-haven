import { requireStaffRole } from "@/lib/server/portal-auth";
import { adminPropertyQuery } from "@/lib/admin-properties";
import { AdminProperties } from "@/components/admin-properties";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export default async function PropertiesPage({ searchParams }: Props) {
  await requireStaffRole("ADMINISTRATOR");
  const query = adminPropertyQuery(await searchParams);
  return <AdminProperties key={query} query={query} />;
}
