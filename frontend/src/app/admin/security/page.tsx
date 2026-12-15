import { redirect } from "next/navigation";

export default async function AdminSecurityPage() {
  redirect("/admin/account");
}
