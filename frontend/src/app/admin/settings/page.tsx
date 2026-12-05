import type { Metadata } from "next";
import { AdministrationSettings } from "@/components/administration-settings";
import { requireStaffRole } from "@/lib/server/portal-auth";

export const metadata: Metadata = { title: "Site settings" };
export default async function SettingsPage() {
  await requireStaffRole("ADMINISTRATOR");
  return <AdministrationSettings />;
}
