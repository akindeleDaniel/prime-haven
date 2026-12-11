import { requireStaffRole } from "@/lib/server/portal-auth";
import { AdminOverview } from "@/components/admin-overview";

export default async function AdminPage() {
  const administrator = await requireStaffRole("ADMINISTRATOR");
  return <>
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">YOUR WORKSPACE</p>
        <h1>Overview</h1>
        <p>Welcome back, {administrator.name}. Here is the current agency overview.</p>
      </div>
    </div>
    <AdminOverview />
  </>;
}
