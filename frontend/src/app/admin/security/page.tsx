import type { Metadata } from "next";
import { AccountSecurity } from "@/components/account-security";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "Account security" };

export default async function AdminSecurityPage() {
  await requireStaffRole("ADMINISTRATOR");
  return <>
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">YOUR ACCOUNT</p>
        <h1>Account security</h1>
      </div>
    </div>
    <AccountSecurity role="ADMINISTRATOR" />
  </>;
}
