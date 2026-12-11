import type { Metadata } from "next";
import { FavouritesList } from "@/components/favourites-list";
import { SiteFooter, SiteHeader } from "@/components/site";
import "../public-pages.css";

export const metadata: Metadata = {
  title: "Favourites", description: "Revisit property listings saved in this browser. Concept project: listings are fictional.",
  alternates: { canonical: "/favourites" }, robots: { index: false, follow: false },
};

export default function FavouritesPage() {
  return <>
    <SiteHeader active="favourites" />
    <main id="main-content" className="public-page">
    <header className="public-page-header">
        <p className="eyebrow">Your collection</p>
        <h1>Favourites.</h1>
        <p>Keep up to 100 homes in this browser. Only listings that are currently public will appear below.</p>
      </header>
    <FavouritesList />
    <p className="concept-line">Concept project: listings are fictional</p>
  </main>
    <SiteFooter />
  </>;
}
