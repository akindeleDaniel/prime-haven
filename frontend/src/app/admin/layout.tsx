import "./admin.css";
import "../inquiry-management.css";
import "../staff-sections.css";
import type { Metadata } from "next";
import { AdminShell } from "@/components/admin-shell";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "Administration", robots: { index: false, follow: false, nocache: true } };

export default async function AdministrationLayout({ children }: { children: React.ReactNode }) {
  const administrator = await requireStaffRole("ADMINISTRATOR");
  return <AdminShell name={administrator.name}>
    {children}
  </AdminShell>;
}
