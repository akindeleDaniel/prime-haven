"use client";

import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site";
import "./public-pages.css";

export default function PublicError({ reset }: {
  reset: () => void;
}) {
  return <>
    <SiteHeader />
    <main id="main-content" className="public-page">
    <header className="public-page-header" role="alert">
        <p className="eyebrow">Something went wrong</p>
        <h1>We couldn’t load this page.</h1>
        <p>Please try again. If the problem continues, you can return to the home page.</p>
      </header>
    <div className="public-page-actions">
        <button className="public-page-action" type="button" onClick={reset}>Try again ↗</button>
        <Link className="public-page-action secondary" href="/">Go home</Link>
      </div>
    <p className="concept-line">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}
