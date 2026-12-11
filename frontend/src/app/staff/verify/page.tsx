import type { Metadata } from "next";
import { StaffAuthLayout } from "@/components/staff-auth-layout";
import { OtpVerification } from "@/components/otp-verification";

export const metadata: Metadata = { title: "Verify your sign in", robots: { index: false, follow: false, nocache: true } };

export default async function VerifyPage({ searchParams }: PageProps<"/staff/verify">) {
  const params = await searchParams;
  return <StaffAuthLayout
    title={<>Verify your <em>sign in.</em>
    </>}
    intro="Enter the six-digit code sent to your account email."
    eyebrow="ACCOUNT SECURITY"
    supportingText="Codes expire after five minutes."
  >
    <OtpVerification setting={params.mode === "setting"} />
  </StaffAuthLayout>;
}
