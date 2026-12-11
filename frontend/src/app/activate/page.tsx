import type { Metadata } from "next";
import { StaffAuthLayout } from "@/components/staff-auth-layout";
import { ActivationForm } from "@/components/staff-activation";
import "./activate.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Activate Agent Account",
  description: "Set your password using your Prime Haven Properties invitation.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
  alternates: { canonical: "/activate" },
  openGraph: { url: "/activate" },
};

export default async function ActivatePage({ searchParams }: PageProps<"/activate">) {
  const { token } = await searchParams;
  const invitation = typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  return <StaffAuthLayout
    title={<>Your next <em>chapter.</em>
    </>}
    intro="Create a password to activate your invited agent account."
    eyebrow="ACCOUNT ACTIVATION"
    supportingText="An invitation is required. Accounts are created by your administrator."
  >
    <ActivationForm token={invitation} />
  </StaffAuthLayout>;
}
