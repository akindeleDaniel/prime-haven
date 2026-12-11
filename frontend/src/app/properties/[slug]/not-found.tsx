import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site";
import "./property-detail.css";

export default function PropertyNotFound() {
  return <>
    <SiteHeader active="properties" />
    <main className="property-detail-page detail-state" id="main-content">
    <p className="eyebrow">The Prime Haven collection</p>
      <h1>Property not found.</h1>
    <p>There is no public listing at this address. Explore the current collection.</p>
    <Link className="detail-primary-link" href="/properties">Browse properties ↗</Link>
    <p className="detail-concept">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}
