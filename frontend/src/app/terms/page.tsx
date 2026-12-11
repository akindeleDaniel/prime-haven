import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site";
import "../public-pages.css";

export const metadata: Metadata = {
  title: "Terms of Use", description: "Important information about using the fictional Prime Haven Properties concept website.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return <>
    <SiteHeader />
    <main id="main-content" className="public-page">
    <header className="public-page-header">
        <p className="eyebrow">Using this site</p>
        <h1>Terms of use.</h1>
        <p>Prime Haven Properties is a portfolio concept. These pages demonstrate a property website and staff workflows, rather than offering real property transactions.</p>
      </header>
    <div className="public-page-grid">
        <div className="public-page-copy">
      <section>
            <h2>Fictional listings</h2>
            <p>Listings, prices, locations and agency contact examples on this site are fictional. They should not be treated as available properties, purchase or rental offers, valuations or proof of legal title.</p>
          </section>
      <section>
            <h2>Inquiries and viewings</h2>
            <p>The inquiry form demonstrates how a visitor can contact the agency or an assigned agent. Sending a viewing request records your preferred date and time; it does not confirm an appointment. Do not use the example phone number, email address or WhatsApp number to seek a real property service.</p>
          </section>
      <section>
            <h2>Saved listings and external links</h2>
            <p>Favourites are stored only in your browser and may disappear if its storage is cleared. WhatsApp and social links, when configured, open services outside this site. See the <Link href="/privacy">Privacy Policy</Link> for how submitted information is handled.</p>
          </section>
    </div>
        <aside className="public-page-aside">
          <p className="eyebrow">Need more detail?</p>
          <h2>Understand the concept.</h2>
          <p>Read how agents prepare listings and how administrators review them before publication.</p>
          <Link href="/about">About Prime Haven <span aria-hidden="true">↗</span>
          </Link>
        </aside>
      </div>
    <p className="concept-line">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}
