import type { Metadata } from "next";
import { StaffAuthLayout } from "@/components/staff-auth-layout";
import { ResetRequestForm } from "@/components/password-recovery";
import "../activate/activate.css";

export const metadata: Metadata = { title: "Reset Password", robots: { index: false, follow: false, nocache: true } };

export default function ForgotPasswordPage() {
  return <StaffAuthLayout
    title={<>Reset your <em>password.</em>
    </>}
    intro="Enter your staff email address to request a reset link."
    eyebrow="PASSWORD RECOVERY"
  >
    <ResetRequestForm />
  </StaffAuthLayout>;
}
