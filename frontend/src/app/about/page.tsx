import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site";
import "../public-pages.css";

export const metadata: Metadata = {
  title: "About Us", description: "Learn how the fictional Prime Haven Properties concept presents and reviews listings.",
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return <>
    <SiteHeader active="about" />
    <main id="main-content" className="public-page">
    <header className="public-page-header">
        <p className="eyebrow">About Prime Haven</p>
        <h1>A more considered way to explore.</h1>
        <p>Prime Haven Properties is a fictional Nigerian property portfolio concept. The listings and agency contact details shown here are for demonstration.</p>
      </header>
    <div className="public-page-grid">
        <div className="public-page-copy">
      <section>
            <h2>How listings appear</h2>
            <p>An agent prepares each property listing, including its details, images and amenities. An administrator reviews a complete submission before it appears on the public site.</p>
            <p>If a published listing changes, the agent submits the updated details for another review. The listing is unavailable to visitors while that review is pending.</p>
          </section>
      <section>
            <h2>What review means</h2>
            <p>The review checks listing completeness, platform policy, image suitability and inconsistent information. It is separate from a professional valuation or legal verification of property title.</p>
          </section>
      <section>
            <h2>Explore at your pace</h2>
            <p>Search by location, property type and budget. Save listings in this browser to revisit them, or open a property page to send an inquiry or request a viewing. A viewing request is not a confirmed appointment.</p>
          </section>
      <div className="public-page-actions">
            <Link className="public-page-action" href="/properties">Explore properties <span aria-hidden="true">↗</span>
            </Link>
            <Link className="public-page-action secondary" href="/contact">Contact us</Link>
          </div>
    </div>
        <aside className="public-page-aside">
          <p className="eyebrow">The concept</p>
          <h2>Homes, presented with clarity.</h2>
          <p>This site demonstrates a public collection, an agent workspace and administrator review. It does not advertise real property offers.</p>
          <Link href="/favourites">View favourites <span aria-hidden="true">↗</span>
          </Link>
        </aside>
      </div>
    <p className="concept-line">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}
