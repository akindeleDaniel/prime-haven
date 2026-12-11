import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site";
import "./public-pages.css";

export default function NotFound() {
  return <>
    <SiteHeader />
    <main id="main-content" className="public-page">
    <header className="public-page-header">
        <p className="eyebrow">Page not found</p>
        <h1>There’s no page here.</h1>
        <p>The address may have changed. Explore the collection or return to the home page.</p>
      </header>
    <div className="public-page-actions">
        <Link className="public-page-action" href="/properties">Browse properties ↗</Link>
        <Link className="public-page-action secondary" href="/">Go home</Link>
      </div>
    <p className="concept-line">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}
