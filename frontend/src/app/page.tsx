import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import Image from "next/image";
import Link from "next/link";
import { fetchDiscovery } from "@/lib/server/discovery";
import { ArchMark, LoadingState, PropertyGrid, PropertySearch, SiteFooter, SiteHeader, StatePanel } from "@/components/site";

export const metadata: Metadata = {
  title: "A Higher Standard of Living",
  description: "Explore a considered collection of Nigerian homes with Prime Haven Properties. Concept project: listings are fictional.",
  alternates: { canonical: "/" },
  openGraph: { title: "A Higher Standard of Living | Prime Haven Properties", description: "A considered collection of Nigerian homes. Concept project: listings are fictional.", type: "website", url: "/" },
  twitter: { card: "summary_large_image", title: "A Higher Standard of Living | Prime Haven Properties", description: "A considered collection of Nigerian homes. Concept project: listings are fictional." },
};

type Card = {
  id: string;
  slug: string;
  title: string;
  purpose: string;
  propertyType: string;
  priceNaira: string;
  rentPeriod: string | null;
  city: string;
  state: string;
  neighbourhood: string;
  bedrooms?: number | null;
  bathrooms?: number | null;
  verified: boolean;
  featured: boolean;
  coverImage: {
    url: string;
    altText: string;
    width: number;
    height: number;
  };
};

type Discovery = {
  data: Card[];
  pagination: {
    total: number;
  };
};

type HomeProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type Result = {
  data: Card[];
  status: "ok" | "error";
};

async function featuredCount(): Promise<number> {
  try {
    const response = await fetchDiscovery("settings");
    if (!response.ok)
      return 0;
    const payload = await response.json() as {
      data: {
        featuredPropertyCount: number;
      };
    };
    return payload.data.featuredPropertyCount;
  } catch {
    return 0;
  }
}

async function listings(params: URLSearchParams): Promise<Result> {
  try {
    const response = await fetchDiscovery("search", params);
    if (!response.ok)
      return { data: [], status: "error" };
    const payload = await response.json() as Discovery;
    return { data: payload.data, status: "ok" };
  } catch {
    return { data: [], status: "error" };
  }
}

async function HomeContent({ searchParams }: HomeProps) {
  await connection();
  const search = await searchParams;
  const query = new URLSearchParams({ page: "1", pageSize: "12" });
  const scalarFilters = ["purpose", "propertyType", "location", "maxPriceNaira"] as const;
  for (const key of scalarFilters) {
    const value = search[key];
    if (typeof value === "string" && value.trim())
      query.set(key, value.trim());
  }
  const hasSearch = scalarFilters.some(key => typeof search[key] === "string" && !!search[key]);
  const featuredParams = new URLSearchParams({ page: "1", pageSize: "12", featuredOnly: "true" });
  const [recent, featured, count] = await Promise.all([listings(query), listings(featuredParams), featuredCount()]);
  const featuredHomes = featured.data.slice(0, Math.min(count, 3));
  const recentHomes = recent.data.slice(0, 3 - featuredHomes.length);
  return <>
    <SiteHeader featured={featuredHomes.length > 0} />
    <main>
      <section className="hero" aria-labelledby="hero-title">
        <Image
          className="hero-photo"
          src="/images/hero-arches.webp"
          alt="Architectural inspiration for Ikoyi, Lagos: a modern stone residence framed by three nested arches."
          fill
          priority
          sizes="100vw"
         />
        <div className="hero-shade" aria-hidden="true" />
        <ArchMark className="hero-watermark" title="" />
        <div className="hero-copy">
          <p className="eyebrow hero-eyebrow">
            <ArchMark className="mini-mark" title="" /> Prime Haven Properties <span className="hero-divider">/</span> Nigeria</p>
          <h1 id="hero-title">A higher standard<br />of <em>living.</em>
          </h1>
          <p className="hero-intro">Considered homes. Thoughtfully found. Begin with a place that feels like yours.</p>
          <a className="hero-cta" href="#discover">Explore homes <span aria-hidden="true">↗</span>
          </a>
        </div>
        <div className="hero-bottom">
          <span>IKOYI, LAGOS</span>
          <span className="photo-credit">Architectural inspiration</span>
        </div>
      </section>

      <section className="search-section" id="discover" aria-label="Find a property">
        <div className="search-intro">
          <p className="eyebrow">Your next address</p>
          <h2>Find your <em>place.</em>
          </h2>
        </div>
        <PropertySearch initial={search} />
      </section>

      {featuredHomes.length > 0 && <section className="section collection-section" id="featured" aria-labelledby="featured-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Selected for you</p>
            <h2 id="featured-title">The <em>featured</em> collection</h2>
          </div>
          <span className="section-count">0{featuredHomes.length} <i>/</i> 0{count}
          </span>
        </div>
        <PropertyGrid properties={featuredHomes} variant="featured" />
        {!recentHomes.length && <Link className="text-link" href="/properties">View all properties <span aria-hidden="true">↗</span></Link>}
      </section>}

      {(recentHomes.length > 0 || !featuredHomes.length) && <section className="section recent-section" aria-labelledby="recent-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">New to the collection</p>
            <h2 id="recent-title">Recently <em>published</em>
            </h2>
          </div>
          <span className="section-note">The latest reviewed homes</span>
        </div>
        {recentHomes.length ? <PropertyGrid properties={recentHomes} /> : <StatePanel kind={recent.status === "error" ? "unavailable" : hasSearch ? "empty-search" : "empty"} />}
        <Link className="text-link" href="/properties">View all properties <span aria-hidden="true">↗</span></Link>
      </section>}

      <section className="editorial" aria-labelledby="editorial-title">
        <div className="editorial-photo-wrap">
          <Image
          className="editorial-photo"
          src="/images/tropical-luxury-home.jpeg"
          alt="Modern tropical villa with palm landscaping and a sculpted stone facade"
          fill
          sizes="(max-width: 700px) 100vw, 45vw"
         />
          <span>Editorial photography · not a listing</span>
          <a
          className="image-credit"
          href="https://www.pexels.com/photo/tropical-luxury-home-with-modern-architecture-34277690/"
          target="_blank"
          rel="noreferrer"
        >Photography by Alef Morais / Pexels</a>
        </div>
        <div className="editorial-copy">
          <p className="eyebrow">A considered point of view</p>
          <h2 id="editorial-title">Space to live<br />a little <em>better.</em>
          </h2>
          <p>Find a home with the details that matter to you. Explore homes by location, type and budget, then save the ones you want to revisit.</p>
          <a href="#discover" className="text-link">Start your search <span aria-hidden="true">↗</span>
          </a>
          <ArchMark className="editorial-mark" title="" />
        </div>
      </section>

      <section className="assurance" id="agency" aria-labelledby="assurance-title">
        <div className="assurance-heading">
          <p className="eyebrow">Confidence in every detail</p>
          <h2 id="assurance-title">Reviewed with <br className="assurance-break" />
            <em>care.</em>
          </h2>
        </div>
        <div className="assurance-detail">
          <span className="assurance-index">01 / HOW WE WORK</span>
          <p>Every listing is reviewed by our agency before it is published. We check the listing details and image suitability, so you can explore with greater clarity.</p>
          <p className="assurance-footnote">Agency review is not a professional valuation or a guarantee of property title.</p>
        </div>
        <ArchMark className="assurance-watermark" title="" />
      </section>
    </main>
    <SiteFooter />
  </>;
}

export default function Home({ searchParams }: HomeProps) {
  return <Suspense fallback={<>
      <SiteHeader />
      <main className="section">
        <LoadingState />
      </main>
    </>}>
    <HomeContent searchParams={searchParams} />
  </Suspense>;
}
