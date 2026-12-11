import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site";
import "../public-pages.css";

export const metadata: Metadata = {
  title: "Privacy Policy", description: "How the Prime Haven Properties concept site handles inquiries, saved listings and staff access.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return <>
    <SiteHeader />
    <main id="main-content" className="public-page">
    <header className="public-page-header">
        <p className="eyebrow">Your information</p>
        <h1>Privacy policy.</h1>
        <p>This page describes how this fictional concept site handles information entered by visitors and staff.</p>
      </header>
    <div className="public-page-grid">
        <div className="public-page-copy">
      <section>
            <h2>Inquiries</h2>
            <p>When you send an inquiry, the site records your name, phone number, email address, message and consent. A viewing request also records your preferred date and time. The assigned agent and administrators can see property inquiries; administrators can see general contact inquiries.</p>
            <p>The site saves an inquiry before attempting email notifications. A successful form submission means the inquiry was stored; it does not guarantee that an email was delivered or that a viewing was arranged.</p>
          </section>
      <section>
            <h2>Saved listings and views</h2>
            <p>Favourites are kept in your browser, with a limit of 100. They are not tied to an account. Your browser also keeps a short-lived marker to avoid counting repeated views of the same listing in one session. The server records an approximate listing view count, without a visitor account or server-side visitor marker.</p>
          </section>
      <section>
            <h2>Staff access and retention</h2>
            <p>Staff sign-in uses a secure session cookie. Inquiry contact details, message text, private follow-up notes and delivery details are automatically anonymised after 24 months. Non-identifying status and date history may remain. Separate verified deletion is available through a controlled administrator process.</p>
          </section>
      <section>
            <h2>Questions</h2>
            <p>Use the <Link href="/contact">Contact page</Link> for a question about information submitted through this concept. Agency contact details may be fictional examples; example numbers and addresses cannot receive messages.</p>
          </section>
    </div>
        <aside className="public-page-aside">
          <p className="eyebrow">A clear choice</p>
          <h2>Send only what is needed.</h2>
          <p>The inquiry form asks for contact details so a response can be made. You can explore listings and keep favourites in your browser without signing in.</p>
          <Link href="/contact">Go to contact <span aria-hidden="true">↗</span>
          </Link>
        </aside>
      </div>
    <p className="concept-line">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}
