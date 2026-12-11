import type { Metadata } from "next";
import { SignInForm } from "@/components/staff-sign-in";
import { StaffAuthLayout } from "@/components/staff-auth-layout";

export const metadata: Metadata = {
  title: "Staff Sign In",
  description: "Secure sign in for Prime Haven Properties staff.",
  robots: { index: false, follow: false, nocache: true },
};

export default async function StaffSignInPage({ searchParams }: PageProps<"/staff/sign-in">) {
  const params = await searchParams;
  return <StaffAuthLayout title={<>Welcome <em>back.</em>
    </>} intro="Sign in to continue to your private workspace." eyebrow="SECURE SIGN IN" supportingText="Access is provided by your Prime Haven administrator.">
    <SignInForm initialMessage={params.reason === "session" ? "Your session has expired or is no longer valid. Please sign in again." : params.reason === "security-changed" ? "Account security updated. Sign in again to continue." : undefined} activated={params.reason === "activated"} />
  </StaffAuthLayout>;
}
