import type { Metadata } from "next";
import { AdminPasswordChange } from "@/components/admin-password-change";
import { AccountSecurity } from "@/components/account-security";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "My account" };

export default async function AdminAccountPage() {
  const administrator = await requireStaffRole("ADMINISTRATOR");
  return <>
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">YOUR ACCOUNT</p>
        <h1>My account</h1>
      </div>
    </div>
    <div className="staff-account-grid">
      <section className="admin-card">
        <h2>Account information</h2>
        <dl className="staff-account-details">
          <div><dt>Name</dt><dd>{administrator.name}</dd></div>
          <div><dt>Email</dt><dd>{administrator.email}</dd></div>
          <div><dt>Phone</dt><dd>{administrator.phone}</dd></div>
          <div><dt>Role</dt><dd>Administrator</dd></div>
        </dl>
      </section>
      <AccountSecurity role="ADMINISTRATOR" />
      <AdminPasswordChange />
    </div>
  </>;
}
