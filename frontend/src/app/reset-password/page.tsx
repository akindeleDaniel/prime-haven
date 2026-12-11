import type { Metadata } from "next";
import { StaffAuthLayout } from "@/components/staff-auth-layout";
import { ResetPasswordForm } from "@/components/password-recovery";
import "../activate/activate.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Choose a New Password", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer", alternates: { canonical: "/reset-password" } };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  const valid = typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  return <StaffAuthLayout title={<>A fresh <em>start.</em>
    </>} intro="Choose a new password for your staff account." eyebrow="PASSWORD RECOVERY">
    <ResetPasswordForm token={valid} />
  </StaffAuthLayout>;
}
