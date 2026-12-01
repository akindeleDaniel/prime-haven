import type { Metadata } from "next";
import Link from "next/link";
import { SignInForm } from "@/components/staff-sign-in";

export const metadata: Metadata = {
  title: "Staff Sign In",
  description: "Secure sign in for Prime Haven Properties staff.",
  robots: { index: false, follow: false, nocache: true },
};

export default async function StaffSignInPage({ searchParams }: PageProps<"/staff/sign-in">) {
  const params = await searchParams;
  return <main className="staff-auth" aria-labelledby="staff-title">
    <section className="staff-auth-photo" aria-label="Prime Haven editorial photography">
      <div className="staff-photo-image" />
      <div className="staff-photo-shade" />
      <div className="staff-photo-caption"><p className="staff-kicker">PRIME HAVEN PROPERTIES <span>·</span> NIGERIA</p><p className="staff-photo-title">A considered<br />way of <em>working.</em></p><p className="staff-photo-note">A private space for the people behind every address.</p></div>
      <span className="staff-photo-credit">Photography by Alef Morais / Pexels</span>
    </section>
    <section className="staff-auth-panel">
      <div className="staff-form-decoration" aria-hidden="true">
        <svg className="staff-form-motif staff-form-motif-top" viewBox="0 0 44 48" fill="none" focusable="false"><use href="/brand-mark.svg#prime-haven-mark" /></svg>
        <svg className="staff-form-motif staff-form-motif-bottom" viewBox="0 0 44 48" fill="none" focusable="false"><use href="/brand-mark.svg#prime-haven-mark" /></svg>
      </div>
      <Link className="staff-brand" href="/" aria-label="Prime Haven Properties home"><svg viewBox="0 0 44 48" aria-hidden="true"><use href="/brand-mark.svg#prime-haven-mark" /></svg><span>PRIME HAVEN<small>PROPERTIES</small></span></Link>
      <div className="staff-form-wrap">
        <p className="staff-kicker staff-form-kicker">STAFF ACCESS <span>·</span> SECURE SIGN IN</p>
        <h1 id="staff-title">Welcome <em>back.</em></h1>
        <p className="staff-form-intro">Sign in to continue to your private workspace.</p>
        <SignInForm initialMessage={params.reason === "session" ? "Your session has expired or is no longer valid. Please sign in again." : undefined} />
        <p className="staff-access-note"><span aria-hidden="true">✳</span> Access is provided by your Prime Haven administrator.</p>
      </div>
      <footer className="staff-auth-footer"><Link href="/">Return to the public website <span aria-hidden="true">↗</span></Link><span>© {new Date().getFullYear()} PRIME HAVEN</span></footer>
    </section>
  </main>;
}
